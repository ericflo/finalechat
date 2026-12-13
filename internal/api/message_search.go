package api

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/ericflo/finalechat/internal/store"
)

// Keep the search text in the request body and out of request URLs.
func (s *Server) handleMessageSearch(w http.ResponseWriter, r *http.Request) {
	var req struct {
		store.MessageSearchFilter
		Query  string `json:"q"`
		Cursor string `json:"cursor"`
		Limit  *int   `json:"limit"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, err)
		return
	}
	req.Query = strings.TrimSpace(req.Query)
	if req.Query == "" || utf8.RuneCountInString(req.Query) > 200 || strings.ContainsRune(req.Query, 0) {
		writeError(w, errValidation("q must contain 1 to 200 characters."))
		return
	}
	switch req.From {
	case "", "me", "terminal", "agent":
	default:
		writeError(w, errValidation("from must be me, terminal or agent."))
		return
	}
	limit := 40
	if req.Limit != nil {
		limit = *req.Limit
		if limit < 1 || limit > 100 {
			writeError(w, errValidation("limit must be between 1 and 100."))
			return
		}
	}
	var cursor *store.Cursor
	if req.Cursor != "" {
		position, err := store.DecodeCursor(req.Cursor)
		if err != nil {
			writeError(w, errValidation("cursor is invalid."))
			return
		}
		cursor = &position
	}
	user := principalFrom(r.Context()).user
	hits, next, err := s.store.SearchMessages(r.Context(), user.ID, req.Query, req.MessageSearchFilter, cursor, limit)
	if err != nil {
		writeError(w, err)
		return
	}
	resp := map[string]any{"messages": hits}
	if next != nil {
		resp["next_cursor"] = next.Encode()
		resp["searched_through"] = next.At
	}
	writeJSON(w, http.StatusOK, resp)
}
