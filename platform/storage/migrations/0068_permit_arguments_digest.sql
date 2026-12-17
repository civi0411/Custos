-- Migration 0068: Add arguments_digest to permits for fail-closed MCP permit binding
ALTER TABLE permits ADD COLUMN arguments_digest TEXT NOT NULL DEFAULT '';
