-- Legacy Hostaway/Google approval workflow removed from the application.
-- Safe to drop: no FK from approvals to reviews; Azzurro dashboard never used this table.
DROP TABLE IF EXISTS approvals;
