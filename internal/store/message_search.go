package store

import (
	"context"

	"github.com/google/uuid"
)

type MessageHit struct {
	MessageExcerpt
	Saved bool `json:"saved"`
}

type MessageSearchFilter struct {
	ThreadID  *uuid.UUID `json:"thread_id,omitempty"`
	From      string     `json:"from"`
	WithFiles bool       `json:"with_files"`
}

// Both search queries alias the message row as m. Only these fixed
// predicates are inserted into SQL, never the supplied filter value.
var messageSenders = map[string]string{
	"":         "TRUE",
	"agent":    "m.sender = 'agent'",
	"me":       "m.sender = 'user' AND m.origin = 'session'",
	"terminal": "m.sender = 'user' AND m.origin = 'token'",
}

func (f MessageSearchFilter) Valid() bool {
	_, ok := messageSenders[f.From]
	return ok
}

func (f MessageSearchFilter) senderPredicate() string {
	if !f.Valid() {
		return "FALSE"
	}
	return messageSenders[f.From]
}

// Give wide results enough text to retain the start of a sentence. Even
// with the ellipsis and 96 preceding characters, the longest supported
// query (200 characters) fits in the 320-character preview. position is
// the SQL expression for the one-based hit, never the query text.
func searchPreviewSQL(position string) string {
	return "CASE WHEN " + position + " > 97 THEN '…' || substr(m.body, " + position + " - 96, 319) ELSE left(m.body, 320) END"
}

// SearchMessages scans at most one batch per request, newest first. Use the
// existing account/time index before inspecting text or filenames. Even a
// query with no matches can return a cursor to continue into older history.
func (s *Store) SearchMessages(ctx context.Context, userID uuid.UUID, query string, filter MessageSearchFilter, cursor *Cursor, limit int) ([]MessageHit, *Cursor, error) {
	const batch = 1000
	if limit < 1 || limit > 100 {
		limit = 40
	}
	args := []any{userID, query, batch, limit + 1, filter.WithFiles}
	scope := ""
	if cursor != nil {
		scope = " AND (created_at, id) < ($6, $7)"
		args = append(args, cursor.At, cursor.ID)
	}
	// Restrict the scan before applying the batch limit. Other conversations
	// must not consume a thread's search budget or advance its cursor.
	if filter.ThreadID != nil {
		args = append(args, *filter.ThreadID)
		scope += " AND thread_id=$" + itoa(len(args))
	}
	// Apply sender and file filters inside the batch so even an excluded
	// final row can mark the continuation. A filename hit already proves
	// the message has files, so check that separately only for body hits.
	rows, err := s.pool.Query(ctx, `
		WITH recent AS (
			SELECT id, thread_id, sender, origin, body, created_at, saved_at
			FROM messages
			WHERE user_id=$1 AND deleted_at IS NULL`+scope+`
			ORDER BY created_at DESC, id DESC LIMIT ($3::int + 1)
		), numbered AS (
			SELECT *, row_number() OVER (ORDER BY created_at DESC, id DESC) AS n,
				count(*) OVER () > $3 AS has_more
			FROM recent
		), candidates AS (
			SELECT m.*, (`+filter.senderPredicate()+`) AS sender_match
			FROM numbered m WHERE m.n <= $3
		), examined AS MATERIALIZED (
			SELECT r.*, CASE WHEN sender_match AND (NOT $5::boolean OR EXISTS (
					SELECT 1 FROM attachments a WHERE a.user_id=$1 AND a.message_id=r.id
				)) THEN strpos(lower(r.body), lower($2)) ELSE 0 END AS hit,
				sender_match AND EXISTS (SELECT 1 FROM attachments a WHERE a.user_id=$1 AND a.message_id=r.id
					AND strpos(lower(a.filename), lower($2)) > 0) AS file_hit
			FROM candidates r
		)
		SELECT m.id, m.thread_id, t.title, t.agent, m.sender, m.origin,
			`+searchPreviewSQL("m.hit")+`,
			ARRAY(SELECT a.filename FROM attachments a WHERE a.user_id=$1 AND a.message_id=m.id ORDER BY a.created_at, a.id),
			m.created_at, m.saved_at IS NOT NULL, m.hit > 0 OR m.file_hit, m.n = $3 AND m.has_more
		FROM examined m JOIN threads t ON t.id=m.thread_id AND t.user_id=$1
		WHERE m.hit > 0 OR m.file_hit OR (m.n = $3 AND m.has_more)
		ORDER BY m.created_at DESC, m.id DESC LIMIT $4`, args...)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	hits := []MessageHit{}
	var next *Cursor
	for rows.Next() {
		var m MessageHit
		var matched, boundary bool
		if err := rows.Scan(&m.ID, &m.ThreadID, &m.Title, &m.Agent, &m.Sender, &m.Origin, &m.Preview, &m.Filenames, &m.CreatedAt, &m.Saved, &matched, &boundary); err != nil {
			return nil, nil, err
		}
		if len(hits) == limit && matched {
			last := hits[len(hits)-1]
			next = &Cursor{At: last.CreatedAt, ID: last.ID}
			break
		}
		if matched {
			hits = append(hits, m)
		}
		if boundary {
			next = &Cursor{At: m.CreatedAt, ID: m.ID}
		}
	}
	return hits, next, rows.Err()
}
