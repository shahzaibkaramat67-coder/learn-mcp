DROP TRIGGER IF EXISTS prevent_last_administrator_delete;

CREATE TRIGGER prevent_last_administrator_delete
BEFORE DELETE ON member
FOR EACH ROW
WHEN
  instr(
    ',' ||
    lower(
      replace(
        replace(
          replace(
            replace(OLD.role, ' ', ''),
            char(9),
            ''
          ),
          char(10),
          ''
        ),
        char(13),
        ''
      )
    ) || ',',
    ',admin,'
  ) > 0
  AND (
    SELECT COUNT(*)
    FROM member AS administrators
    WHERE administrators.organizationId = OLD.organizationId
      AND instr(
        ',' ||
        lower(
          replace(
            replace(
              replace(
                replace(administrators.role, ' ', ''),
                char(9),
                ''
              ),
              char(10),
              ''
            ),
            char(13),
            ''
          )
        ) || ',',
        ',admin,'
      ) > 0
  ) <= 1
BEGIN
  SELECT RAISE(ABORT, 'Cannot remove the last administrator');
END;

DROP TRIGGER IF EXISTS prevent_last_administrator_demotion;

CREATE TRIGGER prevent_last_administrator_demotion
BEFORE UPDATE OF role ON member
FOR EACH ROW
WHEN
  instr(
    ',' ||
    lower(
      replace(
        replace(
          replace(
            replace(OLD.role, ' ', ''),
            char(9),
            ''
          ),
          char(10),
          ''
        ),
        char(13),
        ''
      )
    ) || ',',
    ',admin,'
  ) > 0
  AND instr(
    ',' ||
    lower(
      replace(
        replace(
          replace(
            replace(NEW.role, ' ', ''),
            char(9),
            ''
          ),
          char(10),
          ''
        ),
        char(13),
        ''
      )
    ) || ',',
    ',admin,'
  ) = 0
  AND (
    SELECT COUNT(*)
    FROM member AS administrators
    WHERE administrators.organizationId = OLD.organizationId
      AND instr(
        ',' ||
        lower(
          replace(
            replace(
              replace(
                replace(administrators.role, ' ', ''),
                char(9),
                ''
              ),
              char(10),
              ''
            ),
            char(13),
            ''
          )
        ) || ',',
        ',admin,'
      ) > 0
  ) <= 1
BEGIN
  SELECT RAISE(ABORT, 'Cannot demote the last administrator');
END;

CREATE TABLE IF NOT EXISTS tenant_provisioning_pending (
  orgId TEXT PRIMARY KEY,
  reason TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 1,
  createdAt TEXT NOT NULL,
  updatedAt TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS member_removal_audit (
  id TEXT PRIMARY KEY,
  orgId TEXT NOT NULL,
  removedMemberId TEXT NOT NULL,
  removedUserId TEXT NOT NULL,
  removedByUserId TEXT NOT NULL,
  createdAt TEXT NOT NULL
);
