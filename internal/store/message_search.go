package store

import (
	"context"

	"github.com/google/uuid"
)

type MessageHit struct {
	MessageExcerpt
	Saved bool `json:"saved"`
}

// SearchMessages scans at most one batch per request, newest first. Use the
// existing account/time index before inspecting text or filenames. Even a
// query with no matches can return a cursor to continue into older history.
func (s *Store) SearchMessages(ctx context.Context, userID uuid.UUID, query string, cursor *Cursor, limit int) ([]MessageHit, *Cursor, error) {
	const batch = 1000
	if limit < 1 || limit > 100 {
		limit = 40
	}
	args := []any{userID, query, batch, limit + 1}
	before := ""
	if cursor != nil {
		before = " AND (created_at, id) < ($5, $6)"
		args = append(args, cursor.At, cursor.ID)
	}
	// Keep the final row as a continuation marker if there is more to
	// read. It need not match, and its contents never leave the store.
	rows, err := s.pool.Query(ctx, `
		WITH recent AS (
			SELECT id, thread_id, sender, origin, body, created_at, saved_at
			FROM messages
			WHERE user_id=$1 AND deleted_at IS NULL`+before+`
			ORDER BY created_at DESC, id DESC LIMIT ($3::int + 1)
		), numbered AS (
			SELECT *, row_number() OVER (ORDER BY created_at DESC, id DESC) AS n,
				count(*) OVER () > $3 AS has_more
			FROM recent
		), examined AS MATERIALIZED (
			SELECT r.*, strpos(lower(r.body), lower($2)) AS hit,
				EXISTS (SELECT 1 FROM attachments a WHERE a.user_id=$1 AND a.message_id=r.id
					AND strpos(lower(a.filename), lower($2)) > 0) AS file_hit
			FROM numbered r WHERE r.n <= $3
		)
		SELECT m.id, m.thread_id, t.title, t.agent, m.sender, m.origin,
			CASE WHEN m.hit > 29 THEN '…' || substr(m.body, m.hit-28, 319) ELSE left(m.body, 320) END,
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
