# Durable personal workspace backgrounds

Status: accepted for the requested workspace persistence fix on 2026-12-24.

Personal workspace preferences and uploaded background bytes are stored in the
existing PostgreSQL database. A saved background must survive signing out,
signing in again and starting the backend with a different local data directory.
Storing only a filesystem URL in SQL did not provide that guarantee when the
referenced file was absent on the active backend.

The background adapter uses the existing ImageStore port and content-addressed
URLs. Uploads validate raster signatures and MIME types, remain limited to 5 MiB
per file and the existing 100-image/50-MiB workspace budget, and deduplicate under
a workspace row lock. Workspace deletion cascades to its stored background bytes.
The HTTP boundary continues to require the matching workspace account for reads
and writes; these images are private.

Existing background files remain readable. A saved legacy background is copied
to SQL when successfully read, preserving its URL. A missing legacy file cannot
be recovered from its URL alone. This change creates no external storage service.
Database storage usage includes these bounded image bytes.

Document attachments, Yjs state and historical snapshots retain their existing
filesystem stores and backup/restore behavior. This decision changes only
personal workspace background storage.
