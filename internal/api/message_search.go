package api

import (
	"context"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"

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
	if !req.Valid() {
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
	if req.WithFiles {
		rows := make([]*store.MessageExcerpt, len(hits))
		for i := range hits {
			rows[i] = &hits[i].MessageExcerpt
		}
		if err := s.loadSearchAttachments(r.Context(), user.ID, rows); err != nil {
			writeError(w, err)
			return
		}
	}
	resp := map[string]any{"messages": hits}
	// This also lets a newer web client distinguish an empty thread search
	// from a server that ignored the new filter during a rolling update.
	if req.ThreadID != nil {
		resp["thread_id"] = *req.ThreadID
	}
	if next != nil {
		resp["next_cursor"] = next.Encode()
		resp["searched_through"] = next.At
	}
	writeJSON(w, http.StatusOK, resp)
}

// Only the files view needs preview metadata. Fetch the visible page in
// one query without opening any threads or updating their read markers.
func (s *Server) loadSearchAttachments(ctx context.Context, userID uuid.UUID, rows []*store.MessageExcerpt) error {
	ids := make([]uuid.UUID, len(rows))
	for i, row := range rows {
		ids[i] = row.ID
	}
	files, err := s.store.ListAttachmentsForMessages(ctx, userID, ids)
	if err != nil {
		return err
	}
	for _, row := range rows {
		row.Attachments = files[row.ID]
		for _, file := range row.Attachments {
			decorateAttachment(file)
		}
	}
	return nil
}
