package api

import (
	"context"
	"errors"
	"net/http"

	"github.com/ericflo/finalechat/internal/bus"
	"github.com/ericflo/finalechat/internal/store"
)

// POST /api/v1/messages/{id}/retry. A failed relay delivery is different
// from a network failure: the original already exists in the conversation.
// One explicit retry makes one new user message, even across tabs.
func (s *Server) handleRetryMessage(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user := principalFrom(ctx).user.ID
	id, err := parseUUID(r.PathValue("id"))
	if err != nil {
		writeError(w, err)
		return
	}
	var req struct {
		Target string `json:"target"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, err)
		return
	}
	m, err := s.store.GetMessage(ctx, user, id)
	if err != nil {
		writeError(w, err)
		return
	}
	if m.Sender != store.SenderUser || m.Origin != store.OriginSession {
		writeError(w, errValidation("Only your own replies can be retried."))
		return
	}
	thread, err := s.store.GetThread(ctx, user, m.ThreadID)
	if err != nil {
		writeError(w, err)
		return
	}
	respond := func(message *store.Message, thread *store.Thread, created bool) {
		// Client keys share a namespace with agent posts. Never treat
		// an unrelated message as confirmation of this retry.
		if message.Origin != store.OriginSession || message.Sender != store.SenderUser || message.Meta["finalechat.retry_of"] != id.String() {
			writeError(w, errConflict)
			return
		}
		status := http.StatusOK
		if created {
			status = http.StatusCreated
			s.bus.Publish(context.WithoutCancel(ctx), bus.Event{Type: bus.MessageCreated, UserID: user.String(), ThreadID: thread.ID.String(), MessageID: message.ID.String()})
		}
		decorate(message)
		writeJSON(w, status, map[string]any{"message": sessionMessage{message, message.Saved}, "thread": thread, "created": created})
	}
	key := "relay-retry:" + id.String()
	if existing, err := s.store.FindMessageByClientKey(ctx, user, thread.ID, key); err == nil {
		respond(existing, thread, false)
		return
	} else if !errors.Is(err, store.ErrNotFound) {
		writeError(w, err)
		return
	}

	retry := &store.RelayRetry{Original: id, Target: req.Target}
	changed := &apiError{Status: http.StatusConflict, Code: "invalid_state", Message: "The recipient or delivery status changed. Check the conversation before retrying."}
	if !retry.Allowed(thread) {
		writeError(w, changed)
		return
	}
	meta := store.JSON{"eagent.route": "agent", "finalechat.retry_of": id.String()}
	if source, ok := m.Meta["finalechat.reply_to"].(string); ok {
		meta["finalechat.reply_to"] = source
	}
	if client, ok := m.Meta["eagent.client"]; ok {
		meta["eagent.client"] = client
	}
	in := store.MessageInput{
		Body: m.Body, Format: m.Format, Importance: m.Importance, Meta: meta,
		Sender: store.SenderUser, Origin: store.OriginSession, MarkRead: true,
		ClientKey: key, RelayRetry: retry,
	}
	// Each message owns its attachment rows and objects. Copy from
	// originals, never thumbnails, so deleting one cannot break the other.
	var copies []*store.Attachment
	if len(m.Attachments) > 0 {
		uploadDeadline(w)
		for _, file := range m.Attachments {
			copy, err := s.copyRetryFile(r, file)
			if err != nil {
				s.abandonUploads(copies)
				writeError(w, err)
				return
			}
			copies = append(copies, copy)
			in.AttachmentIDs = append(in.AttachmentIDs, copy.ID)
		}
	}
	message, current, created, err := s.store.CreateMessage(ctx, user, thread.ID, in)
	if errors.Is(err, store.ErrInvalidState) {
		s.abandonUploads(copies)
		writeError(w, changed)
		return
	}
	if err != nil {
		// The transaction may have committed before a connection failure.
		// The orphan sweep can safely reclaim any unclaimed copies.
		writeError(w, err)
		return
	}
	if !created {
		s.abandonUploads(copies)
	}
	respond(message, current, created)
}

func (s *Server) copyRetryFile(r *http.Request, file *store.Attachment) (*store.Attachment, error) {
	if s.blobs == nil {
		return nil, errAttachmentsDisabled
	}
	body, _, _, err := s.blobs.Get(r.Context(), file.ObjectKey)
	if err != nil {
		return nil, errStorage
	}
	defer body.Close()
	copy, err := s.storeUpload(r, file.ThreadID, file.ContentType, file.Filename, body)
	if err == nil && copy.Size != file.Size {
		s.abandonUploads([]*store.Attachment{copy})
		return nil, errStorage
	}
	return copy, err
}
