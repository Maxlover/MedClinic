SET XACT_ABORT ON;

BEGIN TRANSACTION;

DECLARE @ConstraintName sysname = N'CK__DocumentA__Docum__618671AF';
DECLARE @Definition nvarchar(max);
DECLARE @NormalizedDefinition nvarchar(max);

SELECT @Definition = definition
FROM sys.check_constraints
WHERE parent_object_id = OBJECT_ID(N'dbo.DocumentArchive')
  AND name = @ConstraintName;

SET @NormalizedDefinition = LOWER(
  REPLACE(
    REPLACE(
      REPLACE(
        REPLACE(
          REPLACE(@Definition, N'[', N''),
          N']', N''
        ),
        N' ', N''
      ),
      CHAR(13), N''
    ),
    CHAR(10), N''
  )
);

IF @Definition IS NULL
   OR @NormalizedDefinition = N'(documenttype=''lab_result''ordocumenttype=''referral''ordocumenttype=''sick_leave''ordocumenttype=''prescription'')'
BEGIN
  IF @Definition IS NOT NULL
    ALTER TABLE dbo.DocumentArchive
      DROP CONSTRAINT [CK__DocumentA__Docum__618671AF];

  ALTER TABLE dbo.DocumentArchive WITH CHECK
    ADD CONSTRAINT [CK__DocumentA__Docum__618671AF]
    CHECK (
      DocumentType IN (
        'LAB_RESULT',
        'REFERRAL',
        'SICK_LEAVE',
        'PRESCRIPTION',
        'PATIENT_PHOTO'
      )
    );
END
ELSE IF @NormalizedDefinition NOT LIKE N'%documenttype=''patient_photo''%'
BEGIN
  THROW 50002, 'DocumentArchive document type constraint has an unexpected definition.', 1;
END;

COMMIT TRANSACTION;
