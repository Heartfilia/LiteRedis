package config

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
)

var (
	storeMu    sync.Mutex
	configPath string // optional isolated store override for tests
)

func storeLocation() (string, error) {
	if configPath != "" {
		return configPath, nil
	}
	return storageFile("connections.json")
}

// ConfigPath 配置文件路径（诊断页展示、排查问题时用）
func ConfigPath() string {
	path, _ := storeLocation()
	return path
}

// loadStore 从磁盘读取配置（不加锁，调用方负责）
func loadStore() (*ConfigStore, error) {
	configPath, err := storeLocation()
	if err != nil {
		return nil, err
	}
	if _, err := regularFileExists(configPath); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(configPath)
	if os.IsNotExist(err) {
		if err := checkInterruptedSave(configPath); err != nil {
			return nil, err
		}
		return &ConfigStore{Version: 1, Connections: []ConnectionConfig{}, Settings: DefaultSettings()}, nil
	}
	if err != nil {
		return nil, err
	}
	if err := secureConfigPermissions(configPath); err != nil {
		return nil, fmt.Errorf("secure config permissions: %w", err)
	}
	// Fill absent preferences without losing language, revision or history.
	defaults := DefaultSettings()
	store := ConfigStore{Settings: defaults}
	store.Settings.KeyScanCount = 0
	store.Settings.SearchHistoryLimit = 0
	store.Settings.LocalAPIPort = 0
	if err := decodeConfig(data, &store); err != nil {
		backupPath, backupErr := backupCorruptStore(data)
		if backupErr != nil {
			return nil, fmt.Errorf("invalid config JSON at %s: %w (backup failed: %v)", configPath, err, backupErr)
		}
		return nil, fmt.Errorf("invalid config JSON at %s; original preserved and backup saved to %s: %w", configPath, backupPath, err)
	}
	if store.Settings.KeyScanCount == 0 || store.Settings.SearchHistoryLimit == 0 {
		// Older partial settings previously used safe defaults for local access.
		store.Settings.LocalAPIEnabled = false
		store.Settings.LocalAPIRedisEnabled = false
		store.Settings.LocalAPIAuthDisabled = false
		if store.Settings.KeyScanCount == 0 {
			store.Settings.KeyScanCount = defaults.KeyScanCount
		}
		if store.Settings.SearchHistoryLimit == 0 {
			store.Settings.SearchHistoryLimit = defaults.SearchHistoryLimit
		}
	}
	// 旧配置缺少本地 API 字段（port 未配置过为 0）：按默认关闭处理，需要用户显式开启
	if store.Settings.LocalAPIPort == 0 {
		store.Settings.LocalAPIEnabled = false
		store.Settings.LocalAPIPort = defaults.LocalAPIPort
	}
	// 一次性迁移（保存设置时打标，之后不再执行）：
	// 1. 历史默认的每页 20 条提到 200
	// 2. 本地数据提取 API 改为默认关闭，需要进开发者模式手动开启
	if !store.Settings.ScanDefaultMigrated {
		if store.Settings.KeyScanCount == 20 {
			store.Settings.KeyScanCount = 200
		}
		store.Settings.LocalAPIEnabled = false
		store.Settings.ScanDefaultMigrated = true
	}
	ensureUniqueConnectionNames(&store)
	ensureConnectionOrder(&store)
	ensureSSHProfiles(&store)
	return &store, nil
}

// ensureUniqueConnectionNames 一次性整理历史数据：同一分组下的重名连接自动加序号后缀，
// 保证「同组名称唯一」的规则对老配置同样成立（结果会在下一次保存时落盘）
func ensureUniqueConnectionNames(store *ConfigStore) {
	if len(store.Connections) < 2 {
		return
	}
	seen := make(map[string]struct{}, len(store.Connections))
	for i := range store.Connections {
		conn := &store.Connections[i]
		name := strings.TrimSpace(conn.Name)
		group := strings.TrimSpace(conn.Group)
		conn.Group = group
		if name == "" {
			// 空名字属于脏数据，留给用户自己改，这里不硬塞名字
			continue
		}
		key := strings.ToLower(group) + "\x00" + strings.ToLower(name)
		if _, exists := seen[key]; !exists {
			seen[key] = struct{}{}
			conn.Name = name
			continue
		}
		for suffix := 2; ; suffix++ {
			candidate := fmt.Sprintf("%s (%d)", name, suffix)
			candidateKey := strings.ToLower(group) + "\x00" + strings.ToLower(candidate)
			if _, taken := seen[candidateKey]; taken {
				continue
			}
			seen[candidateKey] = struct{}{}
			conn.Name = candidate
			break
		}
	}
}

func backupCorruptStore(data []byte) (string, error) {
	configPath := ConfigPath()
	modifiedAt := time.Now()
	if info, err := os.Stat(configPath); err == nil {
		modifiedAt = info.ModTime()
	}
	digest := sha256.Sum256(data)
	stamp := modifiedAt.UTC().Format("20060102T150405.000000000Z")
	backupPath := fmt.Sprintf("%s.corrupt-%s-%x.bak", configPath, stamp, digest[:6])
	if _, err := os.Stat(backupPath); err == nil {
		return backupPath, nil
	} else if !os.IsNotExist(err) {
		return "", err
	}
	if err := AtomicWriteFile(backupPath, data, 0600); err != nil {
		return "", err
	}
	return backupPath, nil
}

// saveStore 写入磁盘（不加锁，调用方负责）
func saveStore(store *ConfigStore) error {
	configPath, err := storeLocation()
	if err != nil {
		return err
	}
	for i := range store.Connections {
		environment, err := NormalizeConnectionEnvironment(store.Connections[i].Environment)
		if err != nil {
			return err
		}
		store.Connections[i].Environment = environment
	}
	ensureConnectionOrder(store)
	ensureSSHProfiles(store)
	data, err := json.MarshalIndent(store, "", "  ")
	if err != nil {
		return err
	}
	return AtomicWriteFile(configPath, data, 0600)
}

func secureConfigPermissions(path string) error {
	if runtime.GOOS == "windows" {
		return nil
	}
	return os.Chmod(path, 0600)
}

func ensureConnectionOrder(store *ConfigStore) {
	if store == nil {
		return
	}
	sort.SliceStable(store.Connections, func(i, j int) bool {
		left := store.Connections[i]
		right := store.Connections[j]
		if left.SortOrder != right.SortOrder {
			return left.SortOrder < right.SortOrder
		}
		if !left.CreatedAt.Equal(right.CreatedAt) {
			return left.CreatedAt.Before(right.CreatedAt)
		}
		return left.ID < right.ID
	})
	for i := range store.Connections {
		store.Connections[i].SortOrder = i
	}
}

// ListConnections 返回所有连接配置
func ListConnections() ([]ConnectionConfig, error) {
	store, err := readStore()
	if err != nil {
		return nil, err
	}
	ensureConnectionOrder(store)
	return store.Connections, nil
}

func normalizeIconText(value string) string {
	const maxRunes = 4
	cleaned := strings.Map(func(r rune) rune {
		switch r {
		case '\n', '\r', '\t':
			return -1
		}
		return r
	}, value)
	runes := []rune(strings.TrimSpace(cleaned))
	if len(runes) > maxRunes {
		runes = runes[:maxRunes]
	}
	return string(runes)
}

// NormalizeConnectionEnvironment 规范化环境标签；未知标签返回错误，不能静默丢弃生产环境标记。
// 空标签兼容旧配置；该标签不改变 ReadOnly 保护模式。
func NormalizeConnectionEnvironment(value string) (string, error) {
	normalized := strings.ToLower(strings.TrimSpace(value))
	switch normalized {
	case "", "development", "staging", "production":
		return normalized, nil
	default:
		return "", fmt.Errorf("无效的连接环境 %q：仅支持 development、staging、production 或留空", value)
	}
}

// SaveConnection 新建（ID为空）或更新连接配置
func SaveConnection(cfg ConnectionConfig) (ConnectionConfig, error) {
	environment, err := NormalizeConnectionEnvironment(cfg.Environment)
	if err != nil {
		return cfg, err
	}
	cfg.Environment = environment

	store, release, err := beginStoreUpdate()
	if err != nil {
		return cfg, err
	}
	defer release()
	if err := resolveConnectionSSH(store, &cfg); err != nil {
		return cfg, err
	}

	// 同一分组下名称唯一：忽略首尾空格与大小写，避免出现两个看起来一样的连接
	cfg.Name = strings.TrimSpace(cfg.Name)
	cfg.Group = strings.TrimSpace(cfg.Group)
	cfg.IconText = normalizeIconText(cfg.IconText)
	if cfg.Name == "" {
		return cfg, fmt.Errorf("连接名称不能为空")
	}
	for _, existing := range store.Connections {
		if existing.ID == cfg.ID {
			continue
		}
		if strings.TrimSpace(existing.Group) != cfg.Group {
			continue
		}
		if strings.EqualFold(strings.TrimSpace(existing.Name), cfg.Name) {
			if cfg.Group == "" {
				return cfg, fmt.Errorf("默认分组下已存在同名连接「%s」", cfg.Name)
			}
			return cfg, fmt.Errorf("分组「%s」下已存在同名连接「%s」", cfg.Group, cfg.Name)
		}
	}

	now := time.Now()
	if cfg.ID == "" {
		// 新建
		cfg.ID = uuid.New().String()
		cfg.CreatedAt = now
		cfg.UpdatedAt = now
		if cfg.Port == 0 {
			cfg.Port = 6379
		}
		if cfg.SSH != nil && cfg.SSH.Port == 0 {
			cfg.SSH.Port = 22
		}
		cfg.SortOrder = len(store.Connections)
		store.Connections = append(store.Connections, cfg)
	} else {
		// 更新
		found := false
		for i, c := range store.Connections {
			if c.ID == cfg.ID {
				if !cfg.UpdatedAt.Equal(c.UpdatedAt) {
					return cfg, errStaleConfig
				}
				cfg.CreatedAt = c.CreatedAt
				cfg.UpdatedAt = nextUpdatedAt(c.UpdatedAt)
				cfg.SortOrder = c.SortOrder
				store.Connections[i] = cfg
				found = true
				break
			}
		}
		if !found {
			return cfg, errStaleConfig
		}
	}

	if err := saveStore(store); err != nil {
		return cfg, err
	}
	for _, saved := range store.Connections {
		if saved.ID == cfg.ID {
			return saved, nil
		}
	}
	return cfg, nil
}

func ReorderConnections(items []ConnectionOrderItem) error {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return err
	}
	defer release()

	orderByID := make(map[string]ConnectionOrderItem, len(items))
	for _, item := range items {
		orderByID[item.ID] = item
	}

	if len(orderByID) != len(items) || len(items) != len(store.Connections) {
		return errStaleConfig
	}
	for i, conn := range store.Connections {
		item, ok := orderByID[conn.ID]
		if !ok || !item.UpdatedAt.Equal(conn.UpdatedAt) {
			return errStaleConfig
		}
		if conn.Group != item.Group || conn.SortOrder != item.SortOrder {
			store.Connections[i].Group = item.Group
			store.Connections[i].SortOrder = item.SortOrder
			store.Connections[i].UpdatedAt = nextUpdatedAt(conn.UpdatedAt)
		}
	}

	// 拖拽到别的分组后同样要保证同组名称唯一，否则直接拒绝这次排序
	seen := make(map[string]struct{}, len(store.Connections))
	for _, conn := range store.Connections {
		key := strings.ToLower(strings.TrimSpace(conn.Group)) + "\x00" + strings.ToLower(strings.TrimSpace(conn.Name))
		if _, exists := seen[key]; exists {
			group := strings.TrimSpace(conn.Group)
			if group == "" {
				group = "默认分组"
			}
			return fmt.Errorf("分组「%s」下已存在同名连接「%s」，请先改名再移动", group, strings.TrimSpace(conn.Name))
		}
		seen[key] = struct{}{}
	}

	return saveStore(store)
}

// Check the version inside the same lock as the deletion. A context menu
// can outlive both a focus refresh and changes made by another instance.
func DeleteConnection(id string, updatedAt time.Time) error {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return err
	}
	defer release()

	for i, c := range store.Connections {
		if c.ID == id {
			if !c.UpdatedAt.Equal(updatedAt) {
				return errStaleConfig
			}
			store.Connections = append(store.Connections[:i], store.Connections[i+1:]...)
			return saveStore(store)
		}
	}
	return errStaleConfig
}

// GetConnection 通过 ID 获取连接配置
func GetConnection(id string) (*ConnectionConfig, error) {
	store, err := readStore()
	if err != nil {
		return nil, err
	}
	for _, c := range store.Connections {
		if c.ID == id {
			cc := c
			if err := resolveConnectionSSH(store, &cc); err != nil {
				return nil, err
			}
			return &cc, nil
		}
	}
	return nil, nil
}

// GetSettings 获取全局设置
func GetSettings() (AppSettings, error) {
	store, err := readStore()
	if err != nil {
		return DefaultSettings(), err
	}
	settings := store.Settings
	// 端口按构建类型归一化：开发版用 64202、正式版用 64201，两个版本共享同一份配置也不会撞端口
	settings.LocalAPIPort = EffectiveLocalAPIPort(settings.LocalAPIPort)
	return settings, nil
}

// SaveSettings 保存全局设置
func SaveSettings(s AppSettings) error {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return err
	}
	defer release()
	if s.Revision != store.Settings.Revision {
		return errStaleConfig
	}
	s.Revision++
	defaults := DefaultSettings()
	// 用户显式保存过设置，标记迁移完成，后续不再把 20 改成 200
	s.ScanDefaultMigrated = true
	// 边界保护：非法值回退到与新配置一致的默认值。
	if s.KeyScanCount <= 0 {
		s.KeyScanCount = defaults.KeyScanCount
	}
	if s.KeyScanCount > 10000 {
		s.KeyScanCount = 10000
	}
	if s.HashLoadCount <= 0 {
		s.HashLoadCount = defaults.HashLoadCount
	}
	if s.HashLoadCount > 10000 {
		s.HashLoadCount = 10000
	}
	if s.ListLoadCount <= 0 {
		s.ListLoadCount = defaults.ListLoadCount
	}
	if s.ListLoadCount > 10000 {
		s.ListLoadCount = 10000
	}
	if s.SetLoadCount <= 0 {
		s.SetLoadCount = defaults.SetLoadCount
	}
	if s.SetLoadCount > 10000 {
		s.SetLoadCount = 10000
	}
	if s.ZSetLoadCount <= 0 {
		s.ZSetLoadCount = defaults.ZSetLoadCount
	}
	if s.ZSetLoadCount > 10000 {
		s.ZSetLoadCount = 10000
	}
	if s.StreamLoadCount <= 0 {
		s.StreamLoadCount = defaults.StreamLoadCount
	}
	if s.StreamLoadCount > 10000 {
		s.StreamLoadCount = 10000
	}
	if s.SearchHistoryLimit <= 0 {
		s.SearchHistoryLimit = 10
	}
	if s.SearchHistoryLimit > 100 {
		s.SearchHistoryLimit = 100
	}
	if s.KeyDisplayMode == "" {
		s.KeyDisplayMode = "tree"
	}
	if s.FontSizeLevel != "small" && s.FontSizeLevel != "medium" && s.FontSizeLevel != "large" {
		s.FontSizeLevel = "small"
	}
	if s.WatermarkSize < 10 {
		s.WatermarkSize = 10
	}
	if s.WatermarkSize > 48 {
		s.WatermarkSize = 48
	}
	if s.WatermarkAngle < -90 {
		s.WatermarkAngle = -90
	}
	if s.WatermarkAngle > 90 {
		s.WatermarkAngle = 90
	}
	if s.WatermarkOpacity < 1 {
		s.WatermarkOpacity = 1
	}
	if s.WatermarkOpacity > 100 {
		s.WatermarkOpacity = 100
	}
	if s.WatermarkDensity < 1 {
		s.WatermarkDensity = 1
	}
	if s.WatermarkDensity > 5 {
		s.WatermarkDensity = 5
	}
	if s.Language == "" {
		s.Language = "zh"
	}
	// 本地 API：端口范围 1024-65535，非法回退默认；enabled 是独立开关不在此强制
	if s.LocalAPIPort < 1024 || s.LocalAPIPort > 65535 {
		s.LocalAPIPort = defaults.LocalAPIPort
	}
	// 独立写入的字段总是保留磁盘最新值，不能被旧设置快照回退。
	s.LastSeenVersion = store.Settings.LastSeenVersion
	s.OpenedReleaseNotes = store.Settings.OpenedReleaseNotes
	s.OnboardingDone = store.Settings.OnboardingDone
	s.CommandHistory = store.Settings.CommandHistory
	store.Settings = s
	return saveStore(store)
}

// MarkOnboardingDone 记录首次使用向导已看过（之后不再弹）
func MarkOnboardingDone() error {
	store, release, err := beginStoreUpdate()
	if err != nil {
		return err
	}
	defer release()
	if store.Settings.OnboardingDone {
		return nil
	}
	store.Settings.OnboardingDone = true
	return saveStore(store)
}

func releaseNotesKey(version string) string {
	key := strings.TrimSpace(version)
	if strings.HasPrefix(key, "v") || strings.HasPrefix(key, "V") {
		key = key[1:]
	}
	return key
}

// MarkVersionSeen checks and records the opening under one interprocess lock.
// Only the first caller with displayable notes should open the automatic dialog.
func MarkVersionSeen(version string) (bool, error) {
	key := releaseNotesKey(version)
	if key == "" || strings.EqualFold(key, "dev") {
		return false, nil
	}
	store, release, err := beginStoreUpdate()
	if err != nil {
		return false, err
	}
	defer release()
	s := &store.Settings
	previous := releaseNotesKey(s.LastSeenVersion)
	if previous == key || s.OpenedReleaseNotes[key] {
		return false, nil
	}
	if s.OpenedReleaseNotes == nil {
		s.OpenedReleaseNotes = make(map[string]bool)
	}
	// Migrate the legacy marker before replacing it, including unprefixed tags.
	if previous != "" {
		s.OpenedReleaseNotes[previous] = true
	}
	s.OpenedReleaseNotes[key] = true
	s.LastSeenVersion = strings.TrimSpace(version)
	if err := saveStore(store); err != nil {
		return false, err
	}
	return true, nil
}
