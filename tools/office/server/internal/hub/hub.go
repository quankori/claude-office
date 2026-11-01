// Package hub broadcasts messages to connected SSE clients.
package hub

import (
	"encoding/json"
	"fmt"
	"sync"
)

// Hub fans messages out to subscribers; a slow subscriber is dropped (the client reconnects and resyncs).
type Hub struct {
	mu   sync.Mutex
	subs map[chan []byte]struct{}
}

// New creates an empty Hub.
func New() *Hub {
	return &Hub{subs: map[chan []byte]struct{}{}}
}

// Subscribe registers for messages; call cancel when done.
func (h *Hub) Subscribe(buffer int) (<-chan []byte, func()) {
	ch := make(chan []byte, buffer)
	h.mu.Lock()
	h.subs[ch] = struct{}{}
	h.mu.Unlock()
	cancel := func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		if _, ok := h.subs[ch]; ok {
			delete(h.subs, ch)
			close(ch)
		}
	}
	return ch, cancel
}

// Publish sends msg to every subscriber and never blocks.
func (h *Hub) Publish(msg []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.subs {
		select {
		case ch <- msg:
		default:
			delete(h.subs, ch)
			close(ch)
		}
	}
}

// Count is the current number of subscribers.
func (h *Hub) Count() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.subs)
}

// Frame encodes one SSE event: "event: <name>\ndata: <json>\n\n".
func Frame(name string, v any) ([]byte, error) {
	data, err := json.Marshal(v)
	if err != nil {
		return nil, fmt.Errorf("encode SSE %s: %w", name, err)
	}
	out := make([]byte, 0, len(name)+len(data)+16)
	out = append(out, "event: "...)
	out = append(out, name...)
	out = append(out, "\ndata: "...)
	out = append(out, data...)
	out = append(out, "\n\n"...)
	return out, nil
}
