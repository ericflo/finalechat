package api

import (
	"context"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/ericflo/finalechat/internal/bus"
	"github.com/ericflo/finalechat/internal/store"
)

// The underlying Message deliberately omits the user's bookmark from JSON.
// Opt in only on reads made by a signed-in browser.
type sessionMessage struct {
	*store.Message
	Saved bool `json:"saved,omitempty"`
}

func (s *Server) handleSaveMessage(w http.ResponseWriter, r *http.Request) {
	p := principalFrom(r.Context())
	id, err := parseUUID(r.PathValue("id"))
	if err != nil {
		writeError(w, err)
		return
	}
	var req struct {
		Saved optionalBool `json:"saved"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, err)
		return
	}
	if !req.Saved.Set {
		writeError(w, errValidation("saved is required."))
		return
	}
	threadID, err := s.store.SetMessageSaved(r.Context(), p.user.ID, id, req.Saved.Value)
	if err != nil {
		writeError(w, err)
		return
	}
	s.bus.Publish(context.WithoutCancel(r.Context()), bus.Event{Type: bus.MessageSaved, UserID: p.user.ID.String(), ThreadID: threadID.String(), MessageID: id.String()})
	writeJSON(w, http.StatusOK, map[string]any{"message_id": id, "thread_id": threadID, "saved": req.Saved.Value})
}

func (s *Server) handleSavedMessages(w http.ResponseWriter, r *http.Request) {
	p := principalFrom(r.Context())
	q := r.URL.Query()
	f := store.SavedFilter{Query: strings.TrimSpace(q.Get("q"))}
	if utf8.RuneCountInString(f.Query) > 200 || strings.ContainsRune(f.Query, 0) {
		writeError(w, errValidation("q must contain at most 200 characters of text."))
		return
	}
	f.From = q.Get("from")
	if !f.Valid() {
		writeError(w, errValidation("from must be me, terminal or agent."))
		return
	}
	switch q.Get("with_files") {
	case "1", "true":
		f.WithFiles = true
	case "", "0", "false":
	default:
		writeError(w, errValidation("with_files must be true or false."))
		return
	}
	if v := q.Get("thread_id"); v != "" {
		id, err := parseUUID(v)
		if err != nil {
			writeError(w, err)
			return
		}
		f.ThreadID = &id
	}
	if v := q.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 100 {
			writeError(w, errValidation("limit must be between 1 and 100."))
			return
		}
		f.Limit = n
	}
	if v := q.Get("cursor"); v != "" {
		cursor, err := store.DecodeCursor(v)
		if err != nil {
			writeError(w, errValidation("cursor is invalid."))
			return
		}
		f.Cursor = &cursor
	}
	items, next, err := s.store.SavedMessages(r.Context(), p.user.ID, f)
	if err != nil {
		writeError(w, err)
		return
	}
	if f.WithFiles {
		rows := make([]*store.MessageExcerpt, len(items))
		for i := range items {
			rows[i] = &items[i].MessageExcerpt
		}
		if err := s.loadSearchAttachments(r.Context(), p.user.ID, rows); err != nil {
			writeError(w, err)
			return
		}
	}
	resp := map[string]any{"messages": items}
	if next != nil {
		resp["next_cursor"] = next.Encode()
	}
	writeJSON(w, http.StatusOK, resp)
}
