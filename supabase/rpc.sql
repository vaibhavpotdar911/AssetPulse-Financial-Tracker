-- Atomic Postgres RPC functions for multi-step AssetPulse operations.
-- Run this in your Supabase SQL Editor to enable transactional creations & renewals.

CREATE OR REPLACE FUNCTION create_fixed_deposit_with_audit(
  p_id TEXT,
  p_user_id TEXT,
  p_folder_id TEXT,
  p_bank_name TEXT,
  p_account_number TEXT,
  p_principal DOUBLE PRECISION,
  p_annual_rate DOUBLE PRECISION,
  p_compounding_frequency TEXT,
  p_start_date TIMESTAMPTZ,
  p_maturity_date TIMESTAMPTZ,
  p_maturity_amount DOUBLE PRECISION,
  p_total_interest DOUBLE PRECISION,
  p_status TEXT,
  p_is_auto_renew BOOLEAN,
  p_notes TEXT,
  p_audit_id TEXT,
  p_audit_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_folder_exists BOOLEAN;
  v_new_row fixed_deposits%ROWTYPE;
  v_snapshot TEXT;
BEGIN
  IF p_folder_id IS NOT NULL THEN
    SELECT EXISTS(
      SELECT 1 FROM deposit_folders WHERE id = p_folder_id AND "userId" = p_user_id
    ) INTO v_folder_exists;

    IF NOT v_folder_exists THEN
      RAISE EXCEPTION 'Selected folder does not exist';
    END IF;
  END IF;

  INSERT INTO fixed_deposits (
    id, "userId", "folderId", "bankName", "accountNumber", "principalAmount",
    "annualRate", "compoundingFrequency", "startDate", "maturityDate",
    "maturityAmount", "totalInterestEarned", status, "isAutoRenew", notes
  ) VALUES (
    p_id, p_user_id, p_folder_id, p_bank_name, p_account_number, p_principal,
    p_annual_rate, p_compounding_frequency, p_start_date, p_maturity_date,
    p_maturity_amount, p_total_interest, p_status, p_is_auto_renew, p_notes
  )
  RETURNING * INTO v_new_row;

  v_snapshot := jsonb_build_object(
    'action', 'CREATED',
    'timestamp', NOW(),
    'newState', to_jsonb(v_new_row)
  )::TEXT;

  INSERT INTO audit_logs (
    id, "userId", "depositId", action, "bankName", "accountNumber",
    "principalAmount", notes, "snapshotData"
  ) VALUES (
    p_audit_id, p_user_id, p_id, 'CREATED', p_bank_name, p_account_number,
    p_principal, p_audit_notes, v_snapshot
  );

  RETURN to_jsonb(v_new_row);
END;
$$;

CREATE OR REPLACE FUNCTION renew_fixed_deposit(
  p_old_id TEXT,
  p_user_id TEXT,
  p_new_id TEXT,
  p_bank_name TEXT,
  p_account_number TEXT,
  p_principal DOUBLE PRECISION,
  p_annual_rate DOUBLE PRECISION,
  p_compounding_frequency TEXT,
  p_start_date TIMESTAMPTZ,
  p_maturity_date TIMESTAMPTZ,
  p_maturity_amount DOUBLE PRECISION,
  p_total_interest DOUBLE PRECISION,
  p_new_status TEXT,
  p_is_auto_renew BOOLEAN,
  p_notes TEXT,
  p_close_audit_id TEXT,
  p_realized_interest DOUBLE PRECISION,
  p_destination_account TEXT,
  p_close_notes TEXT,
  p_close_snapshot TEXT,
  p_create_audit_id TEXT,
  p_create_notes TEXT,
  p_create_snapshot TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_row fixed_deposits%ROWTYPE;
  v_new_row fixed_deposits%ROWTYPE;
BEGIN
  SELECT * INTO v_old_row
  FROM fixed_deposits
  WHERE id = p_old_id AND "userId" = p_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Deposit not found';
  END IF;

  IF v_old_row.status NOT IN ('CLOSED', 'LIQUIDATED') THEN
    UPDATE fixed_deposits
    SET status = 'CLOSED', "updatedAt" = NOW()
    WHERE id = p_old_id
    RETURNING * INTO v_old_row;

    INSERT INTO audit_logs (
      id, "userId", "depositId", action, "bankName", "accountNumber",
      "principalAmount", "realizedInterest", "penaltyAmount", "dispositionType",
      "destinationAccount", notes, "snapshotData"
    ) VALUES (
      p_close_audit_id, p_user_id, p_old_id, 'CLOSED', p_bank_name, p_account_number,
      v_old_row."principalAmount", p_realized_interest, 0, 'MATURED_REINVESTED',
      p_destination_account, p_close_notes, p_close_snapshot
    );
  END IF;

  INSERT INTO fixed_deposits (
    id, "userId", "folderId", "bankName", "accountNumber", "principalAmount",
    "annualRate", "compoundingFrequency", "startDate", "maturityDate",
    "maturityAmount", "totalInterestEarned", status, "isAutoRenew", notes
  ) VALUES (
    p_new_id, p_user_id, v_old_row."folderId", p_bank_name, p_account_number, p_principal,
    p_annual_rate, p_compounding_frequency, p_start_date, p_maturity_date,
    p_maturity_amount, p_total_interest, p_new_status, p_is_auto_renew, p_notes
  )
  RETURNING * INTO v_new_row;

  INSERT INTO audit_logs (
    id, "userId", "depositId", action, "bankName", "accountNumber",
    "principalAmount", notes, "snapshotData"
  ) VALUES (
    p_create_audit_id, p_user_id, p_new_id, 'CREATED', p_bank_name, p_account_number,
    p_principal, p_create_notes, p_create_snapshot
  );

  RETURN jsonb_build_object(
    'oldDeposit', to_jsonb(v_old_row),
    'newDeposit', to_jsonb(v_new_row)
  );
END;
$$;

CREATE OR REPLACE FUNCTION renew_sip_schedule(
  p_old_id TEXT,
  p_user_id TEXT,
  p_new_id TEXT,
  p_name TEXT,
  p_asset_type TEXT,
  p_frequency TEXT,
  p_installment_amount DOUBLE PRECISION,
  p_day_of_week INTEGER,
  p_day_of_month INTEGER,
  p_start_date TIMESTAMPTZ,
  p_end_date TIMESTAMPTZ,
  p_scheme_code TEXT,
  p_scheme_name TEXT,
  p_folio_number TEXT,
  p_annual_rate DOUBLE PRECISION,
  p_tenure_months INTEGER,
  p_compounding_frequency TEXT,
  p_target_maturity_amount DOUBLE PRECISION,
  p_next_execution_date TIMESTAMPTZ,
  p_notes TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_row sip_schedules%ROWTYPE;
  v_new_row sip_schedules%ROWTYPE;
BEGIN
  UPDATE sip_schedules
  SET status = 'COMPLETED', "updatedAt" = NOW()
  WHERE id = p_old_id AND "userId" = p_user_id
  RETURNING * INTO v_old_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'SIP/RD schedule not found';
  END IF;

  INSERT INTO sip_schedules (
    id, "userId", name, "assetType", frequency, "installmentAmount",
    "dayOfWeek", "dayOfMonth", "startDate", "endDate", "schemeCode",
    "schemeName", "folioNumber", "annualRate", "tenureMonths",
    "compoundingFrequency", "targetMaturityAmount", "nextExecutionDate",
    notes, status, "totalInvested", "installmentsExecuted"
  ) VALUES (
    p_new_id, p_user_id, p_name, p_asset_type, p_frequency, p_installment_amount,
    p_day_of_week, p_day_of_month, p_start_date, p_end_date, p_scheme_code,
    p_scheme_name, p_folio_number, p_annual_rate, p_tenure_months,
    p_compounding_frequency, p_target_maturity_amount, p_next_execution_date,
    p_notes, 'ACTIVE', 0, 0
  )
  RETURNING * INTO v_new_row;

  RETURN jsonb_build_object(
    'oldSip', to_jsonb(v_old_row),
    'renewedSip', to_jsonb(v_new_row)
  );
END;
$$;
