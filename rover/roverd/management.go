package roverd

import (
	"context"
	"encoding/json"
	"log"
	"net/url"
	"sync"
	"time"

	"nhooyr.io/websocket"
)

type ManagementClient struct {
	cfg        *Config
	repo       string
	configPath string
	events     chan RoverEvent
	log        *log.Logger
	restart    func()
	mu         sync.Mutex
	runtime    *WSClient
	media      *MediaSupervisor
	stopping   bool
}

func NewManagementClient(cfg *Config, path string, events chan RoverEvent, logger *log.Logger, restart func()) *ManagementClient {
	return &ManagementClient{cfg: cfg, configPath: path, events: events, log: logger, restart: restart}
}

// Startup can finish while a management action is being accepted. Do not attach
// a new command source once shutdown has begun.
func (m *ManagementClient) SetRuntime(client *WSClient, media *MediaSupervisor) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stopping {
		client.PrepareShutdown()
		return false
	}
	m.runtime, m.media = client, media
	return true
}

func (m *ManagementClient) Run(ctx context.Context) {
	for ctx.Err() == nil {
		if err := m.connect(ctx); err != nil && ctx.Err() == nil {
			m.log.Printf("management connection: %v", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Second):
		}
	}
}

func (m *ManagementClient) connect(parent context.Context) error {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	endpoint, _ := url.Parse(m.cfg.ServerURL)
	endpoint.Path = "/rover/management"
	dialCtx, dialCancel := context.WithTimeout(ctx, dialTimeout)
	conn, _, err := websocket.Dial(dialCtx, endpoint.String(), nil)
	dialCancel()
	if err != nil {
		return err
	}
	defer conn.CloseNow()
	conn.SetReadLimit(1024 * 1024)
	if err := writeJSON(ctx, conn, map[string]any{
		"type": "hello", "name": m.cfg.Name, "config": m.cfg,
		"schema": ConfigurationSchema(), "profiles": m.profileCatalog(), "mediaStatus": m.mediaStatus(), "updateStatus": readUpdateStatus(),
	}); err != nil {
		return err
	}
	errors := make(chan error, 3)
	go func() { errors <- keepalive(ctx, conn) }()
	go func() { errors <- m.read(ctx, conn) }()
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case event := <-m.events:
				if err := writeJSON(ctx, conn, event); err != nil {
					errors <- err
					return
				}
			}
		}
	}()
	go m.forwardHostStats(ctx, conn)
	go m.forwardUpdateStatus(ctx, conn)
	select {
	case <-ctx.Done():
		return ctx.Err()
	case err := <-errors:
		return err
	}
}

func (m *ManagementClient) read(ctx context.Context, conn *websocket.Conn) error {
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return err
		}
		var command managementCommand
		if err := json.Unmarshal(data, &command); err != nil {
			return err
		}
		if command.ID == "" {
			continue
		}
		after, commandErr := m.execute(ctx, command)
		ack := ackMessage{Type: "ack", ID: command.ID, Status: "ok"}
		if commandErr != nil {
			ack.Status = "error"
			ack.Error = commandErr.Error()
		}
		err = writeJSON(ctx, conn, ack)
		// Once configuration is committed, restart even if the acknowledgement
		// cannot reach the server. Reconnection reports the actual saved object.
		if after != nil {
			after()
		}
		if err != nil {
			return err
		}
	}
}

func (m *ManagementClient) SetMedia(media *MediaSupervisor) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.media = media
}

func (m *ManagementClient) SetRepository(repo string) { m.repo = repo }
