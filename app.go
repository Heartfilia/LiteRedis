package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"time"

	"LiteRedis/backend/config"
	"LiteRedis/backend/localapi"
	redisbackend "LiteRedis/backend/redis"
	sshbackend "LiteRedis/backend/ssh"
	"github.com/google/uuid"
	"github.com/redis/go-redis/v9"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

// App struct
type App struct {
	ctx       context.Context
	manager   *redisbackend.ClientManager
	registry  *localapi.KeyRegistry
	apiServer *localapi.Server

	pubsubMu        sync.Mutex
	pubsub          map[string]*pubSubSession
	initWindowState config.WindowState
	stopLogCleanup  func()

	memoryScanMu     sync.Mutex
	memoryScanCancel context.CancelFunc
	valueSearch      valueSearchSlot
	exportMu         sync.Mutex
	exportCancel     context.CancelFunc
	closeMu          sync.Mutex
	closeApproved    bool
	closeGuardReady  bool
	tasksMu          sync.Mutex
	tasks            []*operationRun

	thirdPartyMu            sync.Mutex
	thirdPartyPending       *thirdPartyPendingImport
	operationHistoryEnabled bool
}

// thirdPartyPendingImport keeps a parsed export in memory between the preview
// confirmation and the single write. Passwords never go back to the frontend.
type thirdPartyPendingImport struct {
	token       string
	connections []config.ConnectionConfig
	skipped     []config.ThirdPartySkippedItem
	expiresAt   time.Time
}

const maxThirdPartyImportFileSize = 8 << 20

func (a *App) beforeClose(ctx context.Context) bool {
	a.closeMu.Lock()
	approved := a.closeApproved || !a.closeGuardReady
	a.closeMu.Unlock()
	if approved {
		return false
	}
	wailsruntime.EventsEmit(ctx, "app:close-request")
	return true
}

// FrontendReady leaves native close available if the frontend failed to load.
func (a *App) FrontendReady() {
	a.closeMu.Lock()
	a.closeGuardReady = true
	a.closeMu.Unlock()
}

// CloseApp 由前端在未保存编辑确认通过后调用；退出仍执行 shutdown。
func (a *App) CloseApp() {
	a.closeMu.Lock()
	a.closeApproved = true
	a.closeMu.Unlock()
	if a.ctx != nil {
		wailsruntime.Quit(a.ctx)
	}
}

// MemoryScanProgress 内存体检进度，通过 memory:progress 事件推送
type MemoryScanProgress struct {
	Scanned int64   `json:"scanned"`
	Total   int64   `json:"total"`
	Percent float64 `json:"percent"`
}

type VersionInfo struct {
	Version    string `json:"version"`
	Latest     string `json:"latest"`
	NeedUpdate bool   `json:"need_update"`
	ReleaseURL string `json:"release_url,omitempty"`
	CheckedAt  string `json:"checked_at,omitempty"`
	Error      string `json:"error,omitempty"`
}

// NewApp creates a new App application struct
func NewApp() *App {
	registry := localapi.NewKeyRegistry()
	return &App{
		manager:   redisbackend.NewClientManager(),
		registry:  registry,
		apiServer: localapi.NewServer(registry),
	}
}

// startup is called when the app starts. The context is saved
// so we can call the runtime methods
func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.operationHistoryEnabled = true
	a.stopLogCleanup = config.StartDebugLogCleanup()
	cleanupUpdateCache()
	// 启动本地数据提取 API（默认开启，失败不影响主功能）
	if settings, err := config.GetSettings(); err == nil {
		a.configureLocalAPI(settings)
		if settings.LocalAPIEnabled {
			port := config.EffectiveLocalAPIPort(settings.LocalAPIPort)
			if err := a.apiServer.Start(port); err != nil {
				config.AppendDebugLog("[localapi] start failed: %v", err)
			}
		}
	}
	// 恢复上次窗口位置（X=-1 表示首次启动，让系统居中）
	if a.initWindowState.X != -1 {
		wailsruntime.WindowSetPosition(ctx, a.initWindowState.X, a.initWindowState.Y)
	}
}

// shutdown is called when the app exits
func (a *App) shutdown(ctx context.Context) {
	if a.stopLogCleanup != nil {
		a.stopLogCleanup()
	}
	// 保存窗口尺寸和位置
	w, h := wailsruntime.WindowGetSize(ctx)
	x, y := wailsruntime.WindowGetPosition(ctx)
	_ = config.SaveWindowState(config.WindowState{X: x, Y: y, Width: w, Height: h})

	a.stopAllPubSub()
	a.valueSearch.stop("")
	a.CancelKeyExport()
	a.tasksMu.Lock()
	for _, task := range a.tasks {
		task.cancel()
	}
	a.tasksMu.Unlock()
	a.manager.DisconnectAll()
	a.apiServer.Stop()
}

// GetAppVersion 返回当前构建版本
func (a *App) GetAppVersion() string {
	return AppVersion
}

// ============================================================
// 连接管理
// ============================================================

// ListConnections 返回所有连接配置
func (a *App) ListConnections() ([]config.ConnectionConfig, error) {
	return config.ListConnections()
}

// SaveConnection 新建或更新连接配置
func (a *App) SaveConnection(cfg config.ConnectionConfig) config.OperationResult {
	saved, err := config.SaveConnection(cfg)
	if err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	if a.manager.ApplyConnectionConfig(saved) {
		a.stopPubSub(saved.ID)
		// 传输层变更导致断开，已发布快照一并清除
		a.registry.UnpublishConn(saved.ID)
		return config.OperationResult{
			Success:      true,
			Disconnected: true,
			Message:      "connection settings changed; reconnect required",
		}
	}
	return config.OperationResult{Success: true}
}

func (a *App) ReorderConnections(items []config.ConnectionOrderItem) config.OperationResult {
	if err := config.ReorderConnections(items); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// DeleteConnection 删除连接配置
func (a *App) DeleteConnection(id, updatedAt string) config.OperationResult {
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil {
		return config.OperationResult{Message: "Invalid connection version"}
	}
	if err := config.DeleteConnection(id, version); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	a.Disconnect(id)
	return config.OperationResult{Success: true}
}

// TestConnection 测试连通性（不持久化）
func (a *App) TestConnection(cfg config.ConnectionConfig) config.OperationResult {
	var err error
	cfg, err = config.ResolveConnectionSSH(cfg)
	if err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	if err := redisbackend.TestConnection(cfg); err != nil {
		return config.OperationResult{Success: false, Message: err.Error() + "\nDebug log: " + config.DebugLogPath()}
	}
	return config.OperationResult{Success: true, Message: "连接成功\nDebug log: " + config.DebugLogPath()}
}

func (a *App) ListSSHProfiles() ([]config.SSHProfile, error) {
	return config.ListSSHProfiles()
}

func (a *App) SaveSSHProfile(profile config.SSHProfile) config.SSHProfileResult {
	saved, err := config.SaveSSHProfile(profile)
	if err != nil {
		return config.SSHProfileResult{Message: err.Error()}
	}
	result := config.SSHProfileResult{Success: true, Profile: &saved}
	// Config snapshots are refreshed by SaveSSHProfile. Apply the same transport
	// invalidation as editing a Redis connection; metadata-only edits stay live.
	connections, err := config.ListConnections()
	if err != nil {
		result.Message = "SSH account saved; reload connection settings: " + err.Error()
		return result
	}
	for _, cfg := range connections {
		if cfg.SSHEnabled && cfg.SSHProfileID == saved.ID && a.manager.ApplyConnectionConfig(cfg) {
			a.stopPubSub(cfg.ID)
			a.registry.UnpublishConn(cfg.ID)
			result.DisconnectedIDs = append(result.DisconnectedIDs, cfg.ID)
		}
	}
	return result
}

func (a *App) DeleteSSHProfile(id, updatedAt string) config.OperationResult {
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil {
		return config.OperationResult{Message: "Invalid SSH profile version"}
	}
	if err := config.DeleteSSHProfile(id, version); err != nil {
		return config.OperationResult{Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// TestSSHProfile validates SSH authentication only, without opening a shell,
// port forward or Redis connection. The authenticated client is always closed.
func (a *App) TestSSHProfile(profile config.SSHProfile) config.OperationResult {
	if err := sshbackend.TestSSHConnection(profile.SSH); err != nil {
		return config.OperationResult{Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// ForgetSSHHostFingerprint 删除指定 SSH 主机的已记录指纹（服务器换钥后重置用）
func (a *App) ForgetSSHHostFingerprint(host string, port int) config.OperationResult {
	if err := sshbackend.ForgetKnownHost(host, port); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true, Message: "已重置 SSH 主机指纹，下次连接将重新记录"}
}

// ConnectResult 连接结果，包含初始 DB
type ConnectResult struct {
	Success bool   `json:"success"`
	Stale   bool   `json:"stale,omitempty"`
	Message string `json:"message,omitempty"`
	InitDB  int    `json:"init_db"`
}

// Connect 首次连接使用默认 DB（-1），重连直接打开原会话的 DB。
func (a *App) Connect(id, updatedAt string, sessionDB int) ConnectResult {
	cfg, err := config.GetConnection(id)
	if err != nil {
		return ConnectResult{Success: false, Message: err.Error()}
	}
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if cfg == nil || err != nil || !version.Equal(cfg.UpdatedAt) {
		return ConnectResult{Stale: true, Message: "连接配置已变化，请重新选择连接"}
	}
	if sessionDB == -1 {
		sessionDB = cfg.DB
	}
	if err := a.manager.ConnectForDB(*cfg, sessionDB); err != nil {
		return ConnectResult{Success: false, Message: err.Error() + "\nDebug log: " + config.DebugLogPath()}
	}
	return ConnectResult{Success: true, InitDB: sessionDB}
}

// Disconnect 断开连接
func (a *App) Disconnect(id string) config.OperationResult {
	a.stopPubSub(id)
	a.manager.Disconnect(id)
	a.registry.UnpublishConn(id)
	return config.OperationResult{Success: true}
}

// IsConnected 查询连接状态
func (a *App) IsConnected(id string) bool {
	return a.manager.IsConnected(id)
}

// PingConnection 检测连接是否仍然可用
func (a *App) PingConnection(id string) config.OperationResult {
	if err := a.manager.Ping(id); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// SelectDB 切换数据库
func (a *App) SelectDB(id string, db int) config.OperationResult {
	if err := a.manager.SelectDB(id, db); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	// DB 上下文变化，旧 DB 的快照不再有效
	a.registry.UnpublishConn(id)
	return config.OperationResult{Success: true}
}

// ============================================================
// Key 操作
// ============================================================

// ScanKeys 扫描 key（SCAN + Pipeline 批量 TYPE/TTL），支持 cursor 分页。count<=0 时使用设置中的值，cursor=0 表示第一页。
func (a *App) ScanKeys(connID string, pattern string, count int64, cursor uint64) (config.ScanResult, error) {
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return config.ScanResult{}, err
	}
	cfg, cfgErr := config.GetConnection(connID)
	if cfgErr == nil && cfg != nil && cfg.IsCluster && !cfg.AllowClusterScan {
		normalized := strings.TrimSpace(pattern)
		if normalized == "" || normalized == "*" || strings.ContainsAny(normalized, "*?[") {
			return config.ScanResult{}, nil
		}
	}
	if count <= 0 {
		settings, err := config.GetSettings()
		if err != nil {
			return config.ScanResult{}, err
		}
		count = settings.KeyScanCount
		if count <= 0 {
			count = 100
		}
	}
	return redisbackend.ScanKeys(a.ctx, client, pattern, count, cursor)
}

// GetKeyInfo 获取单个 key 元信息
func (a *App) GetKeyInfo(connID string, key string) (config.RedisKey, error) {
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return config.RedisKey{}, err
	}
	return redisbackend.GetKeyInfo(a.ctx, client, key)
}

// DeleteKey 删除 key
func (a *App) DeleteKey(connID string, key string) config.OperationResult {
	result := a.runWriteNamed(connID, "delete", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.DeleteKey(ctx, client, key)
	})
	if result.Success {
		a.registry.Unpublish(connID, key)
	}
	return result
}

// RenameKey 重命名 key
func (a *App) RenameKey(connID, oldKey, newKey string) config.OperationResult {
	result := a.runWriteNamed(connID, "rename", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.RenameKey(ctx, client, oldKey, newKey)
	})
	if result.Success {
		a.registry.Unpublish(connID, oldKey)
	}
	return result
}

// SetTTL 设置 key TTL
func (a *App) SetTTL(connID, key string, ttlSec int64) config.OperationResult {
	return a.runWriteNamed(connID, "ttl", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.SetTTL(ctx, client, key, ttlSec)
	})
}

// DBSize 获取当前 DB 的 key 总数
func (a *App) DBSize(connID string) (int64, error) {
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return 0, err
	}
	return redisbackend.DBSize(a.ctx, client)
}

// GetConnectionOverview 获取当前连接概览信息
func (a *App) GetConnectionOverview(connID string) (config.RedisConnectionOverview, error) {
	client, cfg, currentDB, err := a.manager.GetClientState(connID)
	if err != nil {
		return config.RedisConnectionOverview{}, err
	}
	ctx, cancel := context.WithTimeout(a.ctx, 8*time.Second)
	defer cancel()
	return redisbackend.GetConnectionOverview(ctx, client, cfg, currentDB)
}

// ExecuteRedisCommand 在当前连接上执行 Redis 命令
// GetConnectionDB 返回连接当前选中的 DB（集群模式固定为 0），供界面展示扫描范围
func (a *App) GetConnectionDB(connID string) (int, error) {
	_, db, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return 0, err
	}
	return db, nil
}

// errReadOnly 保护模式下拒绝写操作的统一错误
var errReadOnly = errors.New("当前连接处于保护模式，已阻止写操作")

// invalidateListCache 列表内容变化后让分页缓存失效
func (a *App) invalidateListCache(connID, key string) {
	_, db, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return
	}
	redisbackend.InvalidateListChunks(connID+"|"+strconv.Itoa(db), key)
}

// ensureWritable 在所有写操作入口校验连接是否处于保护模式。
// 只靠前端置灰不够可靠，后端必须兜底，避免误调用真的改到数据。
func (a *App) ensureWritable(connID string) error {
	cfg, _, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return err
	}
	if cfg.ReadOnly {
		return errReadOnly
	}
	return nil
}

type BatchPreview struct {
	Rows []redisbackend.BatchKeyCheck `json:"rows"`
	Code string                       `json:"code,omitempty"`
}

func (a *App) PreviewBatchKeys(connID string, keys []string, db int, updatedAt string) BatchPreview {
	var rows []redisbackend.BatchKeyCheck
	result := a.withBatchTarget(connID, db, updatedAt, func(ctx context.Context, client redis.UniversalClient) config.BatchKeyResult {
		var err error
		rows, err = redisbackend.CheckBatchKeys(ctx, client, keys)
		if err != nil {
			if redisbackend.RedisErrorCode(err) == "invalid" {
				return config.BatchKeyResult{Code: "invalid"}
			}
			return config.BatchKeyResult{Code: "read_failed"}
		}
		return config.BatchKeyResult{Success: true}
	})
	return BatchPreview{Rows: rows, Code: result.Code}
}

func (a *App) BatchDeleteKeys(connID string, keys []string, db int, updatedAt string) config.BatchKeyResult {
	result := a.withBatchTarget(connID, db, updatedAt, func(ctx context.Context, client redis.UniversalClient) config.BatchKeyResult {
		defer redisbackend.InvalidateConnectionListChunks(connID)
		rows, affected, err := redisbackend.ExecuteDeleteKeys(ctx, client, keys)
		for _, row := range rows {
			if row.Status == "success" || row.Status == "unknown" || row.Code == "missing" {
				a.registry.Unpublish(connID, row.Key)
			}
		}
		result := batchWriteResult(affected, len(keys), err)
		result.Outcomes = rows
		return result
	})
	a.recordBatchOperation("delete", connID, db, "", 0, len(keys), result)
	return result
}

func (a *App) BatchSetKeysTTL(connID string, keys []string, ttlSec int64, db int, updatedAt string) config.BatchKeyResult {
	result := a.withBatchTarget(connID, db, updatedAt, func(ctx context.Context, client redis.UniversalClient) config.BatchKeyResult {
		rows, affected, err := redisbackend.ExecuteKeysTTL(ctx, client, keys, ttlSec)
		result := batchWriteResult(affected, len(keys), err)
		result.Outcomes = rows
		return result
	})
	a.recordBatchOperation("ttl", connID, db, "", 0, len(keys), result)
	return result
}

func (a *App) withPrefixTarget(connID string, keys []string, oldPrefix, newPrefix, mode string, db int, updatedAt string,
	run func(context.Context, redis.UniversalClient) config.BatchKeyResult) config.BatchKeyResult {
	if len(keys) == 0 || db < 0 || strings.TrimSpace(newPrefix) == "" || newPrefix == oldPrefix ||
		!(mode == "add" && oldPrefix == "" || mode == "replace" && strings.TrimSpace(oldPrefix) != "") {
		return config.BatchKeyResult{Code: "invalid", Message: "前缀或修改方式无效"}
	}
	return a.withBatchTarget(connID, db, updatedAt, run)
}

// Preview and every submitted batch independently pin the DB and check the live and saved profile.
func (a *App) withBatchTarget(connID string, db int, updatedAt string,
	run func(context.Context, redis.UniversalClient) config.BatchKeyResult) config.BatchKeyResult {
	changed := config.BatchKeyResult{Code: "target_changed", Message: "目标连接或 DB 已变化，请重新选择"}
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil || db < 0 {
		return changed
	}
	before, cfg, current, err := a.manager.GetClientState(connID)
	if err != nil || cfg.ReadOnly || current != db || !cfg.UpdatedAt.Equal(version) {
		return changed
	}
	client, release, err := a.manager.NewOperationClientForDB(connID, db)
	if err != nil {
		return config.BatchKeyResult{Code: "rejected", Message: err.Error()}
	}
	defer release()
	saved, err := config.GetConnection(connID)
	if err != nil || saved == nil || saved.ReadOnly || !saved.UpdatedAt.Equal(version) || !a.manager.MatchesSavedProfile(*saved) {
		return changed
	}
	after, live, current, err := a.manager.GetClientState(connID)
	if err != nil || after != before || current != db || live.ReadOnly || !live.UpdatedAt.Equal(version) {
		return changed
	}
	ctx, cancel := context.WithTimeout(a.ctx, 30*time.Second)
	defer cancel()
	return run(ctx, client)
}

type PrefixPreview struct {
	Rows []redisbackend.PrefixCheck `json:"rows"`
	Code string                     `json:"code,omitempty"`
}

func (a *App) PreviewRenamePrefix(connID string, keys []string, oldPrefix, newPrefix, mode string, db int, updatedAt string) PrefixPreview {
	var rows []redisbackend.PrefixCheck
	result := a.withPrefixTarget(connID, keys, oldPrefix, newPrefix, mode, db, updatedAt, func(ctx context.Context, client redis.UniversalClient) config.BatchKeyResult {
		var err error
		rows, err = redisbackend.CheckKeyPrefixes(ctx, client, keys, oldPrefix, newPrefix)
		if err != nil {
			if redisbackend.RedisErrorCode(err) == "invalid" {
				return config.BatchKeyResult{Code: "invalid"}
			}
			return config.BatchKeyResult{Code: "read_failed"}
		}
		return config.BatchKeyResult{Success: true}
	})
	return PrefixPreview{Rows: rows, Code: result.Code}
}

// BatchRenamePrefix rechecks destination absence atomically with RENAMENX.
func (a *App) BatchRenamePrefix(connID string, keys []string, oldPrefix, newPrefix, mode string, db int, updatedAt string) config.BatchKeyResult {
	result := a.withPrefixTarget(connID, keys, oldPrefix, newPrefix, mode, db, updatedAt, func(ctx context.Context, client redis.UniversalClient) config.BatchKeyResult {
		defer redisbackend.InvalidateConnectionListChunks(connID)
		rows, renamed, err := redisbackend.ExecuteKeyPrefixes(ctx, client, keys, oldPrefix, newPrefix)
		result := batchWriteResult(renamed, len(keys), err)
		result.Outcomes = rows
		return result
	})
	a.recordBatchOperation("rename", connID, db, "", 0, len(keys), result)
	return result
}

// GetDatabases 返回连接的 DB 数量（集群为 1，读取失败回退 16）
func (a *App) GetDatabases(connID string) int {
	cfg, _, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return 0
	}
	if cfg.IsCluster {
		return 1
	}
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return 0
	}
	return redisbackend.GetDatabaseCount(a.ctx, client)
}

// ExportKeysToFile 把选中的 key 导出到文件，返回实际写入路径（用户取消时为空）
func (a *App) ExportKeysToFile(connID string, keys []string, format string) (resultPath string, resultErr error) {
	_, db, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return "", err
	}
	if len(keys) == 0 {
		return "", errors.New("请先选择要导出的 key")
	}
	if len(keys) > redisbackend.ExportMaxKeys {
		return "", fmt.Errorf("单次最多导出 %d 个 key", redisbackend.ExportMaxKeys)
	}

	ctx, done, err := a.beginKeyExport()
	if err != nil {
		return "", err
	}
	defer done()

	// 文件名带时间戳，连续导出两次不会互相覆盖
	stamp := time.Now().Format("20060102-150405")
	filters := []wailsruntime.FileFilter{}
	defaultName := "literedis-export-" + stamp + ".json"
	if strings.EqualFold(format, "commands") {
		defaultName = "literedis-commands-" + stamp + ".txt"
		filters = append(filters, wailsruntime.FileFilter{DisplayName: "Redis commands", Pattern: "*.txt"})
	} else {
		filters = append(filters, wailsruntime.FileFilter{DisplayName: "JSON", Pattern: "*.json"})
	}

	path, err := wailsruntime.SaveFileDialog(a.ctx, wailsruntime.SaveDialogOptions{
		Title:           "导出 Key",
		DefaultFilename: defaultName,
		Filters:         filters,
	})
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil
	}
	run, err := a.beginOperation("export", connID, db, "", db, len(keys))
	if err != nil {
		return "", err
	}
	defer func() {
		var keyErr *redisbackend.ExportKeyError
		if errors.As(resultErr, &keyErr) {
			run.step(keyErr.Key, false, keyErr.Err, false)
		}
		run.finish(resultErr)
		if errors.Is(resultErr, context.Canceled) {
			resultErr = nil // 和取消保存对话框一致；任务仍显示为已取消。
		}
	}()
	stop := context.AfterFunc(ctx, run.cancel)
	defer stop()
	client, release, err := a.manager.NewOperationClientForDB(connID, db)
	if err != nil {
		return "", err
	}
	defer release()
	if err := config.AtomicWriteStream(path, 0600, func(w io.Writer) error {
		return redisbackend.ExportKeysWithOptions(run.ctx, client, keys, format, w, 0, redisbackend.ExportOptions{
			ChooseRestorableOnly: func(key string) (bool, error) {
				settings, _ := config.GetSettings()
				return chooseRestorableExport(run.ctx, settings.Language, key, wailsruntime.MessageDialog)
			},
			OnKey: func(key string, written bool) { run.step(key, written, nil, false) },
		})
	}); err != nil {
		return "", err
	}
	return path, nil
}

// 同时仅允许一次导出，防止多个大任务叠加内存占用。
func (a *App) beginKeyExport() (context.Context, func(), error) {
	a.exportMu.Lock()
	defer a.exportMu.Unlock()
	if a.exportCancel != nil {
		return nil, nil, errors.New("已有导出任务正在进行，请等待或取消")
	}
	parent := a.ctx
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithTimeout(parent, 10*time.Minute)
	a.exportCancel = cancel
	return ctx, func() {
		cancel()
		a.exportMu.Lock()
		a.exportCancel = nil
		a.exportMu.Unlock()
	}, nil
}

func (a *App) CancelKeyExport() config.OperationResult {
	a.exportMu.Lock()
	defer a.exportMu.Unlock()
	if a.exportCancel != nil {
		a.exportCancel()
	}
	return config.OperationResult{Success: true}
}

// ImportKeysFromFile 从导出的 JSON 文件导入 key（写入当前 DB）
func (a *App) ImportKeysFromFile(connID string, overwrite bool, db int, updatedAt string) (config.BatchKeyResult, error) {
	return a.importKeysFromFile(connID, overwrite, db, updatedAt, func() (string, error) {
		return wailsruntime.OpenFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
			Title: "导入 Key",
			Filters: []wailsruntime.FileFilter{
				{DisplayName: "JSON", Pattern: "*.json"},
			},
		})
	})
}

func (a *App) importKeysFromFile(connID string, overwrite bool, db int, updatedAt string, choose func() (string, error)) (config.BatchKeyResult, error) {
	changed := config.BatchKeyResult{Code: "target_changed", Message: "导入目标已变化，请重新选择"}
	before, cfg, currentDB, err := a.manager.GetClientState(connID)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	version, err := time.Parse(time.RFC3339Nano, updatedAt)
	if err != nil || db != currentDB || !cfg.UpdatedAt.Equal(version) || cfg.ReadOnly {
		return changed, nil
	}

	path, err := choose()
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	if strings.TrimSpace(path) == "" {
		return config.BatchKeyResult{Message: "已取消"}, nil
	}

	info, err := os.Stat(path)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	if info.Size() > 64<<20 {
		return config.BatchKeyResult{Message: "文件超过 64MB，请拆分后再导入"}, nil
	}
	file, err := os.Open(path)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	defer file.Close()
	// Bound the actual read too: the file may grow after Stat.
	data, err := io.ReadAll(io.LimitReader(file, redisbackend.ExportMaxFileBytes+1))
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}

	entries, err := redisbackend.ParseExportJSON(data)
	if err != nil {
		return config.BatchKeyResult{Message: "不是有效的导出文件: " + err.Error()}, nil
	}
	if len(entries) == 0 {
		return config.BatchKeyResult{Message: "文件中没有可导入的 key"}, nil
	}
	if len(entries) > redisbackend.ExportMaxKeys {
		return config.BatchKeyResult{Message: fmt.Sprintf("单次最多导入 %d 个 key", redisbackend.ExportMaxKeys)}, nil
	}

	// Pin the operation pool before the final checks. A native picker can stay
	// open across DB changes or another process saving a new endpoint/policy.
	client, release, err := a.manager.NewOperationClientForDB(connID, db)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	defer release()
	saved, err := config.GetConnection(connID)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	if saved == nil || !saved.UpdatedAt.Equal(version) || saved.ReadOnly || !a.manager.MatchesSavedProfile(*saved) {
		return changed, nil
	}
	after, live, currentDB, err := a.manager.GetClientState(connID)
	if err != nil || before != after || currentDB != db || live.ReadOnly || !live.UpdatedAt.Equal(version) {
		return changed, nil
	}
	run, err := a.beginOperation("import", connID, db, connID, db, len(entries))
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	defer redisbackend.InvalidateConnectionListChunks(connID)
	keys := make([]string, len(entries))
	for i := range entries {
		keys[i] = entries[i].Key
	}
	index := 0
	result := run.batch(keys, func(string) (bool, error, bool) {
		entry := entries[index]
		index++
		if entry.TTL == 0 {
			return false, nil, false
		}
		written, err := redisbackend.WriteExportedKey(run.ctx, client, entry, overwrite)
		return written, err, true
	})
	a.recordTaskOperation(run.snapshot())
	return result, nil
}

// CopyKeysToDatabase 把 key 复制到同一实例的另一个 DB（Redis 6.2+）
func (a *App) CopyKeysToDatabase(connID string, keys []string, dstDB int, overwrite bool) config.BatchKeyResult {
	if err := a.ensureWritable(connID); err != nil {
		return config.BatchKeyResult{Message: err.Error()}
	}
	cfg, db, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}
	}
	if len(keys) == 0 {
		return config.BatchKeyResult{Message: "请先选择要复制的 key"}
	}
	if len(keys) > redisbackend.ExportMaxKeys {
		return config.BatchKeyResult{Message: fmt.Sprintf("单次最多复制 %d 个 key", redisbackend.ExportMaxKeys)}
	}
	if cfg.IsCluster || dstDB < 0 || dstDB == db {
		return config.BatchKeyResult{Message: "请选择不同的有效目标 DB；集群不支持跨 DB 复制"}
	}
	run, err := a.beginOperation("copy", connID, db, connID, dstDB, len(keys))
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}
	}
	client, release, err := a.manager.NewOperationClientForDB(connID, db)
	if err != nil {
		run.finish(err)
		a.recordTaskOperation(run.snapshot())
		return config.BatchKeyResult{Message: err.Error()}
	}
	defer release()
	result := run.batch(keys, func(key string) (bool, error, bool) {
		copied, _, _, err := redisbackend.CopyKeysToDB(run.ctx, client, []string{key}, dstDB, overwrite)
		return copied > 0, err, true
	})
	a.recordTaskOperation(run.snapshot())
	return result
}

// CopyKeysToConnection 把 key 复制到另一个已连接的实例，保留 TTL
func (a *App) CopyKeysToConnection(srcConnID, dstConnID string, keys []string, overwrite bool) (config.BatchKeyResult, error) {
	if err := a.ensureWritable(dstConnID); err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	if srcConnID == dstConnID {
		return config.BatchKeyResult{Message: "源连接和目标连接相同"}, nil
	}
	if len(keys) == 0 {
		return config.BatchKeyResult{Message: "请先选择要复制的 key"}, nil
	}
	if len(keys) > redisbackend.ExportMaxKeys {
		return config.BatchKeyResult{Message: fmt.Sprintf("单次最多复制 %d 个 key", redisbackend.ExportMaxKeys)}, nil
	}
	_, srcDB, err := a.manager.GetConnectionState(srcConnID)
	if err != nil {
		return config.BatchKeyResult{Message: "源连接不可用: " + err.Error()}, nil
	}
	_, dstDB, err := a.manager.GetConnectionState(dstConnID)
	if err != nil {
		return config.BatchKeyResult{Message: "目标连接未连接，请先连上再复制"}, nil
	}

	run, err := a.beginOperation("copy", srcConnID, srcDB, dstConnID, dstDB, len(keys))
	if err != nil {
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	src, releaseSrc, err := a.manager.NewOperationClientForDB(srcConnID, srcDB)
	if err != nil {
		run.finish(err)
		a.recordTaskOperation(run.snapshot())
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	defer releaseSrc()
	dst, releaseDst, err := a.manager.NewOperationClientForDB(dstConnID, dstDB)
	if err != nil {
		run.finish(err)
		a.recordTaskOperation(run.snapshot())
		return config.BatchKeyResult{Message: err.Error()}, nil
	}
	defer releaseDst()
	result := run.batch(keys, func(key string) (bool, error, bool) {
		entry, err := redisbackend.ReadKeyForExport(run.ctx, src, key)
		if err != nil || entry.TTL == 0 {
			return false, err, false
		}
		written, err := redisbackend.WriteExportedKey(run.ctx, dst, entry, overwrite)
		return written, err, true
	})
	a.recordTaskOperation(run.snapshot())
	return result, nil
}

// GetSlowLog 读取当前连接的慢查询记录
func (a *App) GetSlowLog(connID string, count int) ([]config.SlowLogEntry, error) {
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return nil, err
	}
	return redisbackend.GetSlowLog(a.ctx, client, int64(count))
}

// ScanMemoryReport 对流式扫描 key 并生成内存体检报告
func (a *App) ScanMemoryReport(connID string, pattern string, maxKeys int64) (report config.MemoryReport, err error) {
	return a.scanMemoryReport(connID, -1, pattern, maxKeys)
}

// ScanMemoryReportForDB 体检独立选择的 DB，不切换主界面的数据库。
func (a *App) ScanMemoryReportForDB(connID string, db int, pattern string, maxKeys int64) (config.MemoryReport, error) {
	if db < 0 {
		return config.MemoryReport{}, errors.New("无效的 DB")
	}
	return a.scanMemoryReport(connID, db, pattern, maxKeys)
}

func (a *App) scanMemoryReport(connID string, targetDB int, pattern string, maxKeys int64) (report config.MemoryReport, err error) {
	// 集群体检涉及多节点并发扫描，兜底 recover：任何 panic 都转成错误
	// 并写进连接诊断日志，而不是让整个应用闪退
	defer func() {
		if r := recover(); r != nil {
			config.AppendDebugLog("[memory] panic conn=%s pattern=%q: %v\n%s", connID, pattern, r, debug.Stack())
			report = config.MemoryReport{}
			err = fmt.Errorf("内存体检发生内部错误，已记录到诊断日志: %v", r)
		}
	}()
	cfg, _, err := a.manager.GetConnectionState(connID)
	if err != nil {
		return config.MemoryReport{}, err
	}
	if cfg.IsCluster && !cfg.AllowClusterScan {
		normalized := strings.TrimSpace(pattern)
		if normalized == "" || normalized == "*" || strings.ContainsAny(normalized, "*?[") {
			return config.MemoryReport{}, errors.New("该集群连接未开启通配扫描，请填写精确或前缀明确的 pattern")
		}
	}

	a.memoryScanMu.Lock()
	if a.memoryScanCancel != nil {
		a.memoryScanMu.Unlock()
		return config.MemoryReport{}, errors.New("已有体检任务在执行，请先取消")
	}
	parent := a.ctx
	if parent == nil {
		parent = context.Background()
	}
	ctx, cancel := context.WithCancel(parent)
	a.memoryScanCancel = cancel
	a.memoryScanMu.Unlock()
	defer func() {
		cancel()
		a.memoryScanMu.Lock()
		a.memoryScanCancel = nil
		a.memoryScanMu.Unlock()
	}()
	client, db, release, err := a.manager.NewReadClientForDB(connID, targetDB)
	if err != nil {
		return config.MemoryReport{}, err
	}
	defer release()

	// 集群体检时进度回调会从多个 goroutine 并发进入，lastEmit 需要锁保护
	var progressMu sync.Mutex
	lastEmit := time.Time{}
	onProgress := func(scanned, total int64) {
		progressMu.Lock()
		defer progressMu.Unlock()
		if a.ctx == nil || time.Since(lastEmit) < 200*time.Millisecond {
			return
		}
		lastEmit = time.Now()
		percent := 0.0
		if total > 0 {
			percent = float64(scanned) / float64(total) * 100
			if percent > 100 {
				percent = 100
			}
		}
		wailsruntime.EventsEmit(a.ctx, "memory:progress", MemoryScanProgress{
			Scanned: scanned,
			Total:   total,
			Percent: percent,
		})
	}

	startedAt := time.Now()
	config.AppendDebugLog("[memory] begin conn=%s pattern=%q maxKeys=%d", connID, pattern, maxKeys)
	report, err = redisbackend.ScanMemory(ctx, client, pattern, maxKeys, onProgress)
	if err != nil {
		config.AppendDebugLog("[memory] error conn=%s pattern=%q: %v", connID, pattern, err)
		if errors.Is(err, context.Canceled) {
			return config.MemoryReport{}, errors.New("体检已取消")
		}
		return config.MemoryReport{}, err
	}
	config.AppendDebugLog("[memory] done conn=%s scanned=%d totalKeys=%d bytes=%d elapsedMs=%d",
		connID, report.ScannedKeys, report.TotalKeys, report.TotalBytes, time.Since(startedAt).Milliseconds())
	report.ConnID = connID
	report.DB = db
	if a.ctx != nil {
		wailsruntime.EventsEmit(a.ctx, "memory:progress", MemoryScanProgress{
			Scanned: report.ScannedKeys,
			Total:   report.TotalKeys,
			Percent: 100,
		})
	}
	return report, nil
}

// CancelMemoryScan 取消正在执行的体检任务
func (a *App) CancelMemoryScan() config.OperationResult {
	a.memoryScanMu.Lock()
	cancel := a.memoryScanCancel
	a.memoryScanMu.Unlock()
	if cancel == nil {
		return config.OperationResult{Success: false, Message: "当前没有正在执行的体检"}
	}
	cancel()
	return config.OperationResult{Success: true}
}

func (a *App) ExecuteRedisCommand(connID, command string) (config.RedisConsoleResult, error) {
	if cfg, _, err := a.manager.GetConnectionState(connID); err == nil && cfg.ReadOnly {
		if !redisbackend.IsReadOnlyCommandAllowed(command) {
			// 不返回错误，方便前端识别为"需要确认"而不是执行失败
			return config.RedisConsoleResult{
				Success: false,
				Command: command,
				Blocked: true,
				Error:   "当前连接处于保护模式，该命令可能导致写入，需要确认后才能执行",
			}, nil
		}
	}
	return a.executeRedisCommand(connID, command)
}

// ExecuteRedisCommandForce 保护模式下的二次确认入口，前端确认后调用
func (a *App) ExecuteRedisCommandForce(connID, command string) (config.RedisConsoleResult, error) {
	return a.executeRedisCommand(connID, command)
}

func (a *App) executeRedisCommand(connID, command string) (config.RedisConsoleResult, error) {
	ctx, client, done, err := a.operationClient(connID, 15*time.Second)
	if err != nil {
		result := config.RedisConsoleResult{Code: "rejected", Command: command, Error: err.Error()}
		a.recordConsoleOperation(connID, command, result)
		return result, nil
	}
	defer done()
	result := redisbackend.ExecuteRedisCommandWithState(ctx, client, command, connID, a.manager)
	a.recordConsoleOperation(connID, command, result)
	return result, nil
}

// ============================================================
// Value CRUD
// ============================================================

// GetValue 读取 Value（支持 cursor/offset/stream ID 分页）。第一页使用空 streamStart。
func (a *App) GetValue(connID, key string, cursor uint64, offset int, zsetSort, streamStart, keyType string) (config.KeyValue, error) {
	client, db, err := a.manager.GetClientAndDB(connID)
	if err != nil {
		return config.KeyValue{}, err
	}
	settings, err := config.GetSettings()
	if err != nil {
		return config.KeyValue{}, err
	}
	// 每次读取用独立超时 context，防止大 key 阻塞整个应用
	ctx, cancel := context.WithTimeout(a.ctx, 15*time.Second)
	defer cancel()
	scope := connID + "|" + strconv.Itoa(db)
	return redisbackend.GetValue(ctx, client, key, settings, cursor, offset, zsetSort, streamStart, scope, keyType)
}

// SearchValue 按 pattern 搜索 key 内成员（Hash/Set 支持 * 通配符，ZSet 使用 Redis glob，List 使用子串匹配）
// exact=true 时，Set 使用 SIsMember，Hash 使用 HGet 进行精确匹配。
// cursor 在 Hash/Set 模糊搜索时用于继续拉取下一页结果。
func (a *App) SearchValue(connID, key, keyType, pattern string, exact bool, cursor uint64) (config.KeyValue, error) {
	client, err := a.manager.GetClient(connID)
	if err != nil {
		return config.KeyValue{}, err
	}
	settings, err := config.GetSettings()
	if err != nil {
		return config.KeyValue{}, err
	}
	ctx, cancel := context.WithTimeout(a.ctx, 15*time.Second)
	defer cancel()
	return redisbackend.SearchValue(ctx, client, key, keyType, pattern, settings, exact, cursor)
}

// SetString 设置 string
func (a *App) SetString(connID, key, value string) config.OperationResult {
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.SetStringPreserveTTL(ctx, client, key, value)
	})
}

// CreateKey 创建一个新 key。
func (a *App) CreateKey(connID string, req config.CreateKeyRequest) config.OperationResult {
	return a.runWriteNamed(connID, "create", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.CreateKey(ctx, client, req)
	})
}

// HSet 设置 hash field
func (a *App) HSet(connID, key, field, value string) config.OperationResult {
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.HSet(ctx, client, key, field, value)
	})
}

// HDel 删除 hash field
func (a *App) HDel(connID, key, field string) config.OperationResult {
	return a.runWriteNamed(connID, "delete", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.HDel(ctx, client, key, field)
	})
}

// LPush 向 list 头部插入
func (a *App) LPush(connID, key, value string) config.OperationResult {
	defer a.invalidateListCache(connID, key)
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.LPush(ctx, client, key, value)
	})
}

// RPush 向 list 尾部插入
func (a *App) RPush(connID, key, value string) config.OperationResult {
	defer a.invalidateListCache(connID, key)
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.RPush(ctx, client, key, value)
	})
}

// LSet 设置 list 指定索引的值
func (a *App) LSet(connID, key string, index int64, value string) config.OperationResult {
	defer a.invalidateListCache(connID, key)
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.LSet(ctx, client, key, index, value)
	})
}

// LRem 删除 list 中匹配的元素
func (a *App) LRem(connID, key string, count int64, value string) config.OperationResult {
	defer a.invalidateListCache(connID, key)
	return a.runWriteNamed(connID, "delete", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.LRem(ctx, client, key, count, value)
	})
}

// SAdd 向 set 添加成员
func (a *App) SAdd(connID, key, member string) config.OperationResult {
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.SAdd(ctx, client, key, member)
	})
}

// SRem 从 set 删除成员
func (a *App) SRem(connID, key, member string) config.OperationResult {
	return a.runWriteNamed(connID, "delete", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.SRem(ctx, client, key, member)
	})
}

// RenameSetMember 原子重命名 set 成员
func (a *App) RenameSetMember(connID, key, source, destination string) config.OperationResult {
	return a.runWriteNamed(connID, "rename", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.RenameSetMember(ctx, client, key, source, destination)
	})
}

// ZAdd 向 zset 添加成员
func (a *App) ZAdd(connID, key, member string, score float64) config.OperationResult {
	return a.runWriteNamed(connID, "set", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.ZAdd(ctx, client, key, member, score)
	})
}

// ZRem 从 zset 删除成员
func (a *App) ZRem(connID, key, member string) config.OperationResult {
	return a.runWriteNamed(connID, "delete", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.ZRem(ctx, client, key, member)
	})
}

// RenameZSetMember 原子重命名 zset 成员并保留当前 score
func (a *App) RenameZSetMember(connID, key, source, destination string) config.OperationResult {
	return a.runWriteNamed(connID, "rename", func(ctx context.Context, client redis.UniversalClient) error {
		return redisbackend.RenameZSetMember(ctx, client, key, source, destination)
	})
}

// ============================================================
// 设置管理
// ============================================================

// GetSettings 获取全局设置
func (a *App) GetSettings() (config.AppSettings, error) {
	return config.GetSettings()
}

// SaveSettings 保存全局设置
// GetCommandHistory 命令台历史（持久化，最多 100 条）
func (a *App) GetCommandHistory() []string {
	return config.GetCommandHistory()
}

// PushCommandHistory 记录一条执行过的命令
func (a *App) PushCommandHistory(command string) config.OperationResult {
	if err := config.AppendCommandHistory(command); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// ClearCommandHistory 清空命令历史
func (a *App) ClearCommandHistory() config.OperationResult {
	if err := config.ClearCommandHistory(); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// GetOperationRecords returns local write metadata only; values and key names
// are deliberately absent from the persisted records.
func (a *App) GetOperationRecords(query config.OperationRecordQuery) (config.OperationRecordPage, error) {
	return config.GetOperationRecords(query)
}

func (a *App) ClearOperationRecords() config.OperationResult {
	if err := config.ClearOperationRecords(); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// CompleteOnboarding 记录首次使用向导已看过
func (a *App) CompleteOnboarding() config.OperationResult {
	if err := config.MarkOnboardingDone(); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// ExportConnectionsToFile 导出全部连接配置（含明文密码，前端会二次确认）
func (a *App) ExportConnectionsToFile() (string, error) {
	payload, err := config.ExportConnections()
	if err != nil {
		return "", err
	}
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return "", err
	}
	stamp := time.Now().Format("20060102-150405")
	path, err := wailsruntime.SaveFileDialog(a.ctx, wailsruntime.SaveDialogOptions{
		Title:           "导出连接配置",
		DefaultFilename: "literedis-connections-" + stamp + ".json",
		Filters:         []wailsruntime.FileFilter{{DisplayName: "JSON", Pattern: "*.json"}},
	})
	if err != nil {
		return "", err
	}
	if path == "" {
		return "", nil
	}
	if err := config.AtomicWriteFile(path, data, 0600); err != nil {
		return "", err
	}
	return path, nil
}

// ImportConnectionsFromFile 导入连接配置：同 ID 覆盖、同组重名自动加后缀
func (a *App) ImportConnectionsFromFile() (config.ImportSummary, error) {
	path, err := wailsruntime.OpenFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title: "导入连接配置",
		Filters: []wailsruntime.FileFilter{
			{DisplayName: "JSON", Pattern: "*.json"},
		},
	})
	if err != nil {
		return config.ImportSummary{}, err
	}
	if path == "" {
		return config.ImportSummary{}, nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return config.ImportSummary{}, err
	}
	var payload config.ConfigExport
	if err := json.Unmarshal(data, &payload); err != nil {
		return config.ImportSummary{}, fmt.Errorf("不是有效的导出文件: %w", err)
	}
	if payload.App != "" && payload.App != "LiteRedis" {
		return config.ImportSummary{}, fmt.Errorf("不是 LiteRedis 的配置文件")
	}
	summary, err := config.ImportConfiguration(payload.Connections, payload.SSHProfiles)
	if err != nil {
		return summary, err
	}
	// 被覆盖的连接如果传输参数变了，让运行中的实例按新配置重连
	for _, id := range summary.UpdatedIDs {
		cfg, cfgErr := config.GetConnection(id)
		if cfgErr != nil || cfg == nil {
			continue
		}
		if a.manager.ApplyConnectionConfig(*cfg) {
			a.stopPubSub(id)
			a.registry.UnpublishConn(id)
		}
	}
	return summary, nil
}

// PreviewThirdPartyImport reads an AnotherRedisDesktopManager (.ano) or Tiny RDM
// (.zip) export and converts it in memory. Nothing is written until the user
// confirms and the returned single-use token is applied.
func (a *App) PreviewThirdPartyImport(platform string) (config.ThirdPartyImportPreview, error) {
	title, displayName, pattern := "", "", ""
	switch platform {
	case config.ThirdPartyPlatformARDM:
		title, displayName, pattern = "导入 AnotherRedisDesktopManager 连接配置", "AnotherRedisDesktopManager", "*.ano"
	case config.ThirdPartyPlatformTinyRDM:
		title, displayName, pattern = "导入 Tiny RDM 连接配置", "Tiny RDM", "*.zip"
	default:
		return config.ThirdPartyImportPreview{}, fmt.Errorf("不支持的第三方平台")
	}

	path, err := wailsruntime.OpenFileDialog(a.ctx, wailsruntime.OpenDialogOptions{
		Title:   title,
		Filters: []wailsruntime.FileFilter{{DisplayName: displayName, Pattern: pattern}},
	})
	if err != nil {
		return config.ThirdPartyImportPreview{}, err
	}
	preview := config.ThirdPartyImportPreview{Platform: platform}
	if path == "" {
		preview.Canceled = true
		return preview, nil
	}
	preview.FileName = filepath.Base(path)

	info, err := os.Stat(path)
	if err != nil {
		return preview, err
	}
	if info.Size() > maxThirdPartyImportFileSize {
		return preview, fmt.Errorf("文件过大（超过 8MiB）")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return preview, err
	}
	result, err := config.ParseThirdPartyExport(platform, data)
	if err != nil {
		return preview, err
	}
	kept, duplicates := config.FilterThirdPartyDuplicates(result.Connections)
	result.Connections = kept
	result.Skipped = append(result.Skipped, duplicates...)
	preview.Total = result.Total
	preview.Importable = len(result.Connections)
	preview.Skipped = len(result.Skipped)
	preview.SkippedItems = result.Skipped
	preview.Warnings = result.Warnings
	if result.Total == 0 {
		return preview, fmt.Errorf("文件里没有连接配置")
	}
	if len(result.Connections) == 0 {
		// Everything was unsupported: report the reasons without offering a write.
		return preview, nil
	}

	preview.Renamed = config.CountThirdPartyNameConflicts(result.Connections)
	token := uuid.NewString()
	a.thirdPartyMu.Lock()
	a.thirdPartyPending = &thirdPartyPendingImport{
		token:       token,
		connections: result.Connections,
		skipped:     result.Skipped,
		expiresAt:   time.Now().Add(15 * time.Minute),
	}
	a.thirdPartyMu.Unlock()
	preview.Token = token
	return preview, nil
}

// ApplyThirdPartyImport merges the previously previewed connections as new
// entries. It never overwrites an existing LiteRedis connection.
func (a *App) ApplyThirdPartyImport(token string) (config.ImportSummary, error) {
	a.thirdPartyMu.Lock()
	pending := a.thirdPartyPending
	a.thirdPartyPending = nil
	a.thirdPartyMu.Unlock()

	if pending == nil || token == "" || pending.token != token {
		return config.ImportSummary{}, fmt.Errorf("导入预览已失效，请重新选择文件")
	}
	if time.Now().After(pending.expiresAt) {
		return config.ImportSummary{}, fmt.Errorf("导入预览已过期，请重新选择文件")
	}

	connections, duplicates := config.FilterThirdPartyDuplicates(pending.connections)
	summary, err := config.ImportConfiguration(connections, nil)
	if err != nil {
		return summary, err
	}
	// Preview-time skips (unsupported features and endpoints that already
	// existed when the file was opened) are not part of ImportConfiguration,
	// so fold them into the same summary. Duplicates found only at apply time
	// are counted separately to avoid double counting.
	summary.Skipped += len(pending.skipped)
	for _, item := range pending.skipped {
		summary.Messages = append(summary.Messages, "跳过「"+item.Name+"」："+item.Reason)
	}
	if len(duplicates) > 0 {
		summary.Skipped += len(duplicates)
		for _, item := range duplicates {
			summary.Messages = append(summary.Messages, "跳过「"+item.Name+"」："+item.Reason)
		}
	}
	for _, id := range summary.UpdatedIDs {
		cfg, cfgErr := config.GetConnection(id)
		if cfgErr != nil || cfg == nil {
			continue
		}
		if a.manager.ApplyConnectionConfig(*cfg) {
			a.stopPubSub(id)
			a.registry.UnpublishConn(id)
		}
	}
	return summary, nil
}

// CancelThirdPartyImport discards a pending preview when the user closes the
// confirmation dialog without importing.
func (a *App) CancelThirdPartyImport(token string) config.OperationResult {
	a.thirdPartyMu.Lock()
	if a.thirdPartyPending != nil && a.thirdPartyPending.token == token {
		a.thirdPartyPending = nil
	}
	a.thirdPartyMu.Unlock()
	return config.OperationResult{Success: true}
}

// MarkVersionSeen distinguishes a concurrent opening from a persistence error.
func (a *App) MarkVersionSeen(version string) config.OperationResult {
	first, err := config.MarkVersionSeen(version)
	if err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	if !first {
		return config.OperationResult{Success: true, Code: "already_seen"}
	}
	return config.OperationResult{Success: true}
}

func (a *App) SaveSettings(s config.AppSettings) config.OperationResult {
	if err := config.SaveSettings(s); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	// 本地 API 开关/端口/调试开关变化时同步配置并重启服务
	a.configureLocalAPI(s)
	if err := a.apiServer.Apply(s); err != nil {
		config.AppendDebugLog("[localapi] apply settings failed: %v", err)
		return config.OperationResult{Success: false, Code: "settings_saved_api_failed", Message: "设置已保存，但本地 API 服务启动失败: " + err.Error()}
	}
	return config.OperationResult{Success: true}
}

// ============================================================
// 本地数据提取 API
// ============================================================

// PublishKeyValue 前端上报提取数据（点击「浏览器解析」时写入唯一槽位）
func (a *App) PublishKeyValue(connID string, kv config.KeyValue, db int, nonce string) config.OperationResult {
	// 记录连接名（展示用）
	connName := ""
	if cfg, _, err := a.manager.GetConnectionState(connID); err == nil {
		connName = cfg.Name
	}
	if err := a.registry.Publish(connID, kv.Key, kv, db, connName, nonce); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}

// LocalAPIInfo 本地 API 运行信息
type LocalAPIInfo struct {
	Running bool   `json:"running"`
	Port    int    `json:"port"`
	Token   string `json:"token"`
	Error   string `json:"error,omitempty"`
}

// GetLocalAPIInfo 获取本地 API 服务状态与 token
func (a *App) GetLocalAPIInfo() LocalAPIInfo {
	info := a.apiServer.Info()
	return LocalAPIInfo{Running: info.Running, Port: info.Port, Token: info.Token}
}

// RegenerateLocalAPIToken 换发本地 API token（旧 token 立即失效）
func (a *App) RegenerateLocalAPIToken() config.OperationResult {
	if err := a.apiServer.RegenerateToken(); err != nil {
		return config.OperationResult{Success: false, Message: err.Error()}
	}
	return config.OperationResult{Success: true}
}
