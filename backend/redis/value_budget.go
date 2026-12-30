package redis

import (
	"context"
	"errors"
	"net"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

// These are per search, not per database or per TCP connection. Unlabelled
// profiles have the same limits as staging; the UI shows the effective limits.
type ValueSearchLimits struct {
	Keys     int
	Batch    int
	Interval time.Duration
	PerKey   int
	Bytes    int64
}

func ValueLimits(environment string) ValueSearchLimits {
	switch environment {
	case "development":
		return ValueSearchLimits{1000, 16, 80 * time.Millisecond, 128 << 10, 32 << 20}
	case "staging", "":
		return ValueSearchLimits{500, 10, 150 * time.Millisecond, 128 << 10, 16 << 20}
	default:
		return ValueSearchLimits{100, 5, 300 * time.Millisecond, 64 << 10, 5 << 20}
	}
}

var errSearchBudget = errors.New("value search response budget exhausted")

// Count the Redis protocol stream after TLS/SSH unwrapping. This includes
// metadata, binary data, nonmatches, failed reads and connection setup. A
// collection page can exceed its estimate, so enforce the cap at Read too.
type SearchMeter struct {
	ctx      context.Context
	limit    int64
	mu       sync.Mutex
	ready    *sync.Cond
	used     int64
	reserved int64
	failure  string
}

// Attach only to a fresh private operation client, never to a shared pool.
func NewSearchMeter(ctx context.Context, client redis.UniversalClient, limit int64) *SearchMeter {
	m := &SearchMeter{ctx: ctx, limit: limit}
	m.ready = sync.NewCond(&m.mu)
	client.AddHook(m)
	if cluster, ok := client.(*redis.ClusterClient); ok {
		cluster.OnNewNode(func(node *redis.Client) { node.AddHook(m) })
	}
	return m
}

func (m *SearchMeter) Stats() (int64, string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.used, m.failure
}

func (m *SearchMeter) check() error {
	if err := m.ctx.Err(); err != nil {
		return err
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.used >= m.limit {
		// The last response can fit exactly. Only a further attempt to
		// read/issue a command makes the current batch incomplete.
		m.failure = "budget"
		return errSearchBudget
	}
	if m.failure != "" {
		return errors.New("value search interrupted")
	}
	return nil
}

type searchConn struct {
	net.Conn
	meter *SearchMeter
	stop  func() bool
}

func (m *SearchMeter) DialHook(next redis.DialHook) redis.DialHook {
	return func(ctx context.Context, network, addr string) (net.Conn, error) {
		if err := m.check(); err != nil {
			return nil, err
		}
		// The pool may dial with its own background context. Stop that
		// attempt as well, and do not redial after a transport failure.
		dialCtx, cancel := context.WithCancel(ctx)
		stopDial := context.AfterFunc(m.ctx, cancel)
		conn, err := next(dialCtx, network, addr)
		stopDial()
		cancel()
		if err != nil {
			m.record(err)
			return nil, err
		}
		// Interrupt a blocked socket read on Stop instead of waiting for the
		// normal connection deadline. All connections here are disposable.
		stop := context.AfterFunc(m.ctx, func() { _ = conn.Close() })
		return &searchConn{Conn: conn, meter: m, stop: stop}, nil
	}
}

func (c *searchConn) Close() error {
	c.stop()
	return c.Conn.Close()
}

func (c *searchConn) Write(p []byte) (int, error) {
	if err := c.meter.check(); err != nil {
		return 0, err
	}
	return c.Conn.Write(p)
}

func (c *searchConn) Read(p []byte) (int, error) {
	m := c.meter
	// Concurrent cluster nodes reserve from the same allowance. Do not hold
	// the lock during network I/O; refund unused space after short reads.
	m.mu.Lock()
	for m.used < m.limit && m.used+m.reserved == m.limit && m.ctx.Err() == nil && m.failure == "" {
		m.ready.Wait()
	}
	if err := m.ctx.Err(); err != nil {
		m.mu.Unlock()
		return 0, err
	}
	remaining := m.limit - m.used - m.reserved
	if m.failure != "" {
		m.mu.Unlock()
		return 0, errors.New("value search interrupted")
	}
	if remaining <= 0 {
		m.failure = "budget"
		m.mu.Unlock()
		return 0, errSearchBudget
	}
	size := min(int64(len(p)), remaining)
	m.reserved += size
	m.mu.Unlock()
	n, err := c.Conn.Read(p[:size])
	m.mu.Lock()
	m.used += int64(n)
	m.reserved -= size
	m.ready.Broadcast()
	m.mu.Unlock()
	return n, err
}

// A pipeline may report a Redis error first and a transport failure later.
// The latter must stop any remaining collection pages and future batches.
func (m *SearchMeter) record(err error) {
	if optionalMetricError(err) {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.failure == "" {
		m.failure = "failed"
		if isTimeoutError(err) {
			m.failure = "timeout"
		}
		m.ready.Broadcast()
	}
}

func (m *SearchMeter) ProcessHook(next redis.ProcessHook) redis.ProcessHook {
	return func(ctx context.Context, cmd redis.Cmder) error {
		if err := m.check(); err != nil {
			cmd.SetErr(err)
			return err
		}
		err := next(ctx, cmd)
		m.record(err)
		return err
	}
}

func (m *SearchMeter) ProcessPipelineHook(next redis.ProcessPipelineHook) redis.ProcessPipelineHook {
	return func(ctx context.Context, cmds []redis.Cmder) error {
		if err := m.check(); err != nil {
			for _, cmd := range cmds {
				cmd.SetErr(err)
			}
			return err
		}
		err := next(ctx, cmds)
		m.record(err)
		for _, cmd := range cmds {
			m.record(cmd.Err())
		}
		return err
	}
}
