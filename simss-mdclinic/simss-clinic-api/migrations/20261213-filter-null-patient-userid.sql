SET XACT_ABORT ON;

BEGIN TRANSACTION;

IF EXISTS (
  SELECT 1
  FROM sys.key_constraints
  WHERE parent_object_id = OBJECT_ID(N'dbo.Patients')
    AND name = N'UQ__Patients__1788CCADF5B0A873'
)
BEGIN
  ALTER TABLE dbo.Patients
    DROP CONSTRAINT [UQ__Patients__1788CCADF5B0A873];
END;

IF NOT EXISTS (
  SELECT 1
  FROM sys.indexes i
  JOIN sys.index_columns ic
    ON ic.object_id = i.object_id
   AND ic.index_id = i.index_id
  JOIN sys.columns c
    ON c.object_id = ic.object_id
   AND c.column_id = ic.column_id
  WHERE i.object_id = OBJECT_ID(N'dbo.Patients')
    AND i.name = N'UX_Patients_UserID_NotNull'
    AND i.is_unique = 1
    AND i.has_filter = 1
    AND LOWER(
      REPLACE(REPLACE(REPLACE(i.filter_definition, N'[', N''), N']', N''), N' ', N'')
    ) = N'(useridisnotnull)'
    AND c.name = N'UserID'
    AND ic.key_ordinal = 1
    AND ic.is_included_column = 0
    AND NOT EXISTS (
      SELECT 1
      FROM sys.index_columns extra
      WHERE extra.object_id = i.object_id
        AND extra.index_id = i.index_id
        AND extra.key_ordinal > 1
    )
)
BEGIN
  IF EXISTS (
    SELECT 1
    FROM sys.indexes
    WHERE object_id = OBJECT_ID(N'dbo.Patients')
      AND name = N'UX_Patients_UserID_NotNull'
  )
  BEGIN
    THROW 50001, 'UX_Patients_UserID_NotNull exists with an unexpected definition.', 1;
  END;

  CREATE UNIQUE INDEX [UX_Patients_UserID_NotNull]
    ON dbo.Patients (UserID)
    WHERE UserID IS NOT NULL;
END;

COMMIT TRANSACTION;
