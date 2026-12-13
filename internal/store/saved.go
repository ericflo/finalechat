package store

import (
	"context"
	"time"

	"github.com/google/uuid"
)

// SetMessageSaved deliberately leaves thread activity and read markers alone.
// Repeating the same request keeps the original place in the saved list.
func (s *Store) SetMessageSaved(ctx context.Context, userID, id uuid.UUID, saved bool) (uuid.UUID, error) {
	var threadID uuid.UUID
	err := s.pool.QueryRow(ctx, `UPDATE messages
		SET saved_at = CASE WHEN $3 THEN coalesce(saved_at, now()) ELSE NULL END
		WHERE user_id=$1 AND id=$2 AND deleted_at IS NULL
		RETURNING thread_id`, userID, id, saved).Scan(&threadID)
	return threadID, translate(err)
}

// Load current state on delivery so reordered notifications converge.
func (s *Store) IsMessageSaved(ctx context.Context, userID, id uuid.UUID) (bool, error) {
	var saved bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM messages WHERE user_id=$1 AND id=$2 AND saved_at IS NOT NULL AND deleted_at IS NULL
	)`, userID, id).Scan(&saved)
	return saved, err
}

type MessageExcerpt struct {
	ID          uuid.UUID     `json:"id"`
	ThreadID    uuid.UUID     `json:"thread_id"`
	Title       string        `json:"title"`
	Agent       string        `json:"agent"`
	Sender      string        `json:"sender"`
	Origin      string        `json:"origin"`
	Preview     string        `json:"preview"`
	Filenames   []string      `json:"filenames"`
	Attachments []*Attachment `json:"attachments,omitempty"`
	CreatedAt   time.Time     `json:"created_at"`
}

type SavedMessage struct {
	MessageExcerpt
	SavedAt time.Time `json:"saved_at"`
}

type SavedFilter struct {
	MessageSearchFilter
	Cursor   *Cursor
	ThreadID *uuid.UUID
	Query    string
	Limit    int
}

// SavedMessages includes archived threads. Keep previews bounded even for
// pages of large reports, and search the full body and attached filenames.
func (s *Store) SavedMessages(ctx context.Context, userID uuid.UUID, f SavedFilter) ([]SavedMessage, *Cursor, error) {
	if f.Limit <= 0 || f.Limit > 100 {
		f.Limit = 40
	}
	args := []any{userID, f.Limit + 1}
	where := "m.user_id=$1 AND m.saved_at IS NOT NULL AND m.deleted_at IS NULL"
	if f.From != "" {
		where += " AND (" + f.senderPredicate() + ")"
	}
	if f.WithFiles {
		where += " AND EXISTS (SELECT 1 FROM attachments a WHERE a.message_id=m.id AND a.user_id=m.user_id)"
	}
	if f.Cursor != nil {
		args = append(args, f.Cursor.At, f.Cursor.ID)
		where += " AND (m.saved_at, m.id) < ($3, $4)"
	}
	if f.ThreadID != nil {
		args = append(args, *f.ThreadID)
		where += " AND m.thread_id=$" + itoa(len(args))
	}
	preview := "left(m.body, 320)"
	if f.Query != "" {
		// The search is literal. A match late in a long report should be
		// visible even on a phone that shows just a few lines of preview.
		args = append(args, f.Query)
		position := func(column string) string {
			return "strpos(lower(" + column + "), lower($" + itoa(len(args)) + "))"
		}
		body := position("m.body")
		preview = "CASE WHEN " + body + ">29 THEN '…' || substr(m.body, " + body + "-28, 319) ELSE " + preview + " END"
		where += " AND (" + body + ">0 OR " + position("t.title") + ">0 OR " + position("t.agent") +
			">0 OR EXISTS (SELECT 1 FROM attachments a WHERE a.message_id=m.id AND a.user_id=m.user_id AND " + position("a.filename") + ">0))"
	}
	rows, err := s.pool.Query(ctx, `SELECT m.id, m.thread_id, t.title, t.agent, m.sender, m.origin, `+preview+`,
		ARRAY(SELECT a.filename FROM attachments a WHERE a.message_id=m.id AND a.user_id=m.user_id ORDER BY a.created_at, a.id),
		m.created_at, m.saved_at
		FROM messages m JOIN threads t ON t.id=m.thread_id AND t.user_id=m.user_id
		WHERE `+where+` ORDER BY m.saved_at DESC, m.id DESC LIMIT $2`, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	out := []SavedMessage{}
	for rows.Next() {
		var m SavedMessage
		if err := rows.Scan(&m.ID, &m.ThreadID, &m.Title, &m.Agent, &m.Sender, &m.Origin, &m.Preview, &m.Filenames, &m.CreatedAt, &m.SavedAt); err != nil {
			return nil, nil, err
		}
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, nil, err
	}
	var next *Cursor
	if len(out) > f.Limit {
		out = out[:f.Limit]
		last := out[len(out)-1]
		next = &Cursor{At: last.SavedAt, ID: last.ID}
	}
	return out, next, nil
}
