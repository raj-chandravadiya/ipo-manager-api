-- Table: lookups
CREATE TABLE IF NOT EXISTS lookups (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code VARCHAR(50) UNIQUE NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE lookups IS 'Master registry for controlled enum categories and classifications.';
COMMENT ON COLUMN lookups.code IS 'Unique programmatic identifier for the lookup category (e.g. USER_ROLES, IPO_STATUS).';

-- Table: configurations
CREATE TABLE IF NOT EXISTS configurations (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    reference_code VARCHAR(100) UNIQUE NOT NULL,
    value TEXT NOT NULL,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE configurations IS 'System configuration key-values, external registrar portal registries, and metadata.';
COMMENT ON COLUMN configurations.reference_code IS 'Unique configuration reference code identifier (e.g. REGISTRAR_KFINTECH, REGISTRAR_PORTALS).';
COMMENT ON COLUMN configurations.value IS 'Configuration payload, portal URL or serialized JSON.';

-- Table: schedulers
CREATE TABLE IF NOT EXISTS schedulers (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) UNIQUE NOT NULL,
    description TEXT,
    task_handler VARCHAR(150) NOT NULL,
    cron_expression VARCHAR(50) NOT NULL,
    timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kolkata',
    payload JSONB,
    is_active BOOLEAN NOT NULL DEFAULT true,
    is_running BOOLEAN NOT NULL DEFAULT false,
    max_retries INT NOT NULL DEFAULT 0,
    last_run_at TIMESTAMPTZ,
    next_run_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE schedulers IS 'Job configuration and operational state for periodic and on-demand background tasks.';
COMMENT ON COLUMN schedulers.name IS 'Human-readable unique identifier for the job.';
COMMENT ON COLUMN schedulers.task_handler IS 'Identifier mapping to registered task handler in Node.js handlers registry.';
COMMENT ON COLUMN schedulers.cron_expression IS 'Standard 5-part cron syntax expression (e.g. 0 9 * * 1-5).';
COMMENT ON COLUMN schedulers.is_running IS 'Distributed execution lock flag to prevent overlapping runs.';

-- Table: lookup_details
CREATE TABLE IF NOT EXISTS lookup_details (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    lookup_id BIGINT NOT NULL REFERENCES lookups(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    metadata JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_lookup_details_lookup_code UNIQUE(lookup_id, code)
);

COMMENT ON TABLE lookup_details IS 'Specific master options mapped to a lookup category.';
COMMENT ON COLUMN lookup_details.code IS 'Programmatic code for the specific option (e.g. USER, ADMIN, OPEN).';

-- Table: scheduler_logs
CREATE TABLE IF NOT EXISTS scheduler_logs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    scheduler_id BIGINT NOT NULL REFERENCES schedulers(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL,
    trigger_type VARCHAR(20) NOT NULL DEFAULT 'CRON',
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    duration_ms INT,
    attempt_number INT NOT NULL DEFAULT 1,
    output_summary JSONB,
    error_message TEXT,
    error_stack TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE scheduler_logs IS 'Immutable execution history and audit trail for scheduler job runs.';
COMMENT ON COLUMN scheduler_logs.status IS 'Execution outcome status: RUNNING, SUCCESS, FAILED, or SKIPPED.';
COMMENT ON COLUMN scheduler_logs.trigger_type IS 'Trigger origin: CRON or MANUAL.';
COMMENT ON COLUMN scheduler_logs.output_summary IS 'JSON result payload or summary metrics returned by handler.';

-- Table: users
CREATE TABLE IF NOT EXISTS users (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    pan_number VARCHAR(10) UNIQUE NOT NULL,
    mobile_number VARCHAR(15) UNIQUE NOT NULL,
    role_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE users IS 'Registered application users and administrators.';
COMMENT ON COLUMN users.pan_number IS 'PAN number of the registered application user. Unique identifier.';
COMMENT ON COLUMN users.mobile_number IS 'Mobile number for authentication and messaging notifications.';

-- Table: user_otps
CREATE TABLE IF NOT EXISTS user_otps (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose VARCHAR(50) NOT NULL DEFAULT 'EMAIL_VERIFICATION',
    otp_code VARCHAR(10) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 5,
    consumed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_user_otps_user_purpose ON user_otps(user_id, purpose);
COMMENT ON TABLE user_otps IS 'One-time passcodes stored for user email verification and password reset events.';

-- Table: ipos
CREATE TABLE IF NOT EXISTS ipos (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_name VARCHAR(255) NOT NULL,
    symbol VARCHAR(50),
    ipo_type_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    status_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    min_price NUMERIC(12, 2) NOT NULL,
    max_price NUMERIC(12, 2) NOT NULL,
    lot_size INTEGER NOT NULL,
    issue_size NUMERIC(15, 2),
    gmp_price NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
    gmp_percentage NUMERIC(8, 2),
    listing_price NUMERIC(12, 2),
    listing_percentage NUMERIC(8, 2),
    current_price NUMERIC(12, 2),
    current_percentage NUMERIC(8, 2),
    current_price_fetched_at TIMESTAMPTZ,
    open_date DATE NOT NULL,
    close_date DATE NOT NULL,
    allotment_date DATE,
    listing_date DATE,
    lead_managers TEXT,
    registrar VARCHAR(255),
    registrar_url TEXT,
    is_allotment_declared BOOLEAN NOT NULL DEFAULT false,
    allotment_declared_at TIMESTAMPTZ,
    is_manual_creation BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE ipos IS 'Master registry for global IPOs curated manually or via web scraping.';
COMMENT ON COLUMN ipos.is_manual_creation IS 'True if manually entered or modified by Admin.';
COMMENT ON COLUMN ipos.gmp_price IS 'Grey market premium price snapshot in INR.';
COMMENT ON COLUMN ipos.gmp_percentage IS 'Grey market premium percentage calculated relative to issue max_price.';
COMMENT ON COLUMN ipos.min_price IS 'Minimum price (floor price) of the IPO price band.';
COMMENT ON COLUMN ipos.max_price IS 'Maximum price (cap price) of the IPO price band.';
COMMENT ON COLUMN ipos.listing_price IS 'Debut listing price per share on stock exchange.';
COMMENT ON COLUMN ipos.listing_percentage IS 'Percentage gain/loss at listing relative to issue max_price.';
COMMENT ON COLUMN ipos.current_price IS 'Current market live rate (CMP / LTP) per share.';
COMMENT ON COLUMN ipos.current_percentage IS 'Current market profit/loss percentage relative to issue max_price.';
COMMENT ON COLUMN ipos.current_price_fetched_at IS 'Timestamp when current_price was last fetched on demand from market/scraper source.';
COMMENT ON COLUMN ipos.registrar IS 'Name of the registrar handling allotment and refund processing.';
COMMENT ON COLUMN ipos.registrar_url IS 'Official allotment status verification portal URL of the registrar.';
COMMENT ON COLUMN ipos.is_allotment_declared IS 'True when registrar officially announces basis of allotment on portal.';
COMMENT ON COLUMN ipos.allotment_declared_at IS 'Timestamp when allotment declaration was detected.';

-- Table: ipo_subscription_details
CREATE TABLE IF NOT EXISTS ipo_subscription_details (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ipo_id BIGINT NOT NULL REFERENCES ipos(id) ON DELETE CASCADE,
    subscription_type_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    category_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    offered_units NUMERIC(15, 2) NOT NULL DEFAULT 0,
    applied_units NUMERIC(15, 2) NOT NULL DEFAULT 0,
    subscription_times NUMERIC(10, 2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_ipo_subscription UNIQUE(ipo_id, subscription_type_id, category_id)
);

COMMENT ON TABLE ipo_subscription_details IS 'Subscription and application breakup details for an IPO.';
COMMENT ON COLUMN ipo_subscription_details.subscription_type_id IS 'Type of metric: BY_SHARE (offered/applied shares) or BY_APPLICATION (reserved/applied apps).';

-- Table: demat_accounts
CREATE TABLE IF NOT EXISTS demat_accounts (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    holder_type_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    holder_name VARCHAR(150) NOT NULL,
    pan_number VARCHAR(10),
    mobile_number VARCHAR(15) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE demat_accounts IS 'Demat account profiles managed by the authenticated user.';
COMMENT ON COLUMN demat_accounts.pan_number IS 'PAN number of the account holder. Required for OWN and FAMILY_FRIEND; null for THIRD_PARTY.';

-- Table: funding_sources
CREATE TABLE IF NOT EXISTS funding_sources (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_type_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    demat_account_id BIGINT REFERENCES demat_accounts(id) ON DELETE RESTRICT,
    investor_name VARCHAR(150) NOT NULL,
    bank_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    funding_method_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    upi_id VARCHAR(100),
    account_last_four VARCHAR(4),
    display_label VARCHAR(200) NOT NULL,
    mobile_number VARCHAR(15),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE funding_sources IS 'Payment methods and accounts used to fund IPO bids.';
COMMENT ON COLUMN funding_sources.display_label IS 'Formatted label (e.g. RAJ-HDFC-raj@upi or BANTY-SBI-NETBANKING).';

-- Table: ipo_applications
CREATE TABLE IF NOT EXISTS ipo_applications (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ipo_id BIGINT NOT NULL REFERENCES ipos(id) ON DELETE RESTRICT,
    demat_account_id BIGINT NOT NULL REFERENCES demat_accounts(id) ON DELETE RESTRICT,
    funding_source_id BIGINT NOT NULL REFERENCES funding_sources(id) ON DELETE RESTRICT,
    application_type_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    category_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    lots_applied INTEGER NOT NULL DEFAULT 1,
    shares_applied INTEGER NOT NULL,
    applied_amount NUMERIC(12, 2) NOT NULL,
    commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    pan_number VARCHAR(10),
    status_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    shares_allotted INTEGER NOT NULL DEFAULT 0,
    allotted_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    refund_amount NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    sale_price NUMERIC(12, 2),
    sale_date DATE,
    settlement_status_id BIGINT NOT NULL REFERENCES lookup_details(id) ON DELETE RESTRICT,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMENT ON TABLE ipo_applications IS 'Applications/bids submitted for an IPO, tracking allotment, refunds, and sales.';
COMMENT ON COLUMN ipo_applications.commission_rate IS 'Application-specific commission percentage snapshot captured at creation.';

-- Table: allotment_checks
CREATE TABLE IF NOT EXISTS allotment_checks (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    application_id BIGINT NOT NULL REFERENCES ipo_applications(id) ON DELETE CASCADE,
    pan_number VARCHAR(10) NOT NULL,
    applicant_name VARCHAR(150),
    application_number VARCHAR(50),
    shares_applied INTEGER NOT NULL DEFAULT 0,
    shares_allotted INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(50) NOT NULL,
    source VARCHAR(50) NOT NULL DEFAULT 'REGISTRAR',
    checked_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_allotment_check_application UNIQUE(application_id)
);

COMMENT ON TABLE allotment_checks IS 'Cache of application-level IPO allotment verification lookups from registrars.';

-- Triggers
CREATE TRIGGER trg_configurations_updated_at BEFORE UPDATE ON configurations FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_schedulers_updated_at BEFORE UPDATE ON schedulers FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_scheduler_logs_updated_at BEFORE UPDATE ON scheduler_logs FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_lookups_updated_at BEFORE UPDATE ON lookups FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_lookup_details_updated_at BEFORE UPDATE ON lookup_details FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_ipos_updated_at BEFORE UPDATE ON ipos FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_ipo_subscription_details_updated_at BEFORE UPDATE ON ipo_subscription_details FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_demat_accounts_updated_at BEFORE UPDATE ON demat_accounts FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_funding_sources_updated_at BEFORE UPDATE ON funding_sources FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_ipo_applications_updated_at BEFORE UPDATE ON ipo_applications FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();
CREATE TRIGGER trg_allotment_checks_updated_at BEFORE UPDATE ON allotment_checks FOR EACH ROW EXECUTE FUNCTION update_timestamp_column();

-- Indexes
CREATE UNIQUE INDEX IF NOT EXISTS uq_demat_user_pan ON demat_accounts (user_id, pan_number) WHERE pan_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ipo_applications_user_status ON ipo_applications (user_id, status_id);
CREATE INDEX IF NOT EXISTS idx_ipo_applications_user_ipo ON ipo_applications (user_id, ipo_id);
CREATE INDEX IF NOT EXISTS idx_ipo_applications_user_demat ON ipo_applications (user_id, demat_account_id);
CREATE INDEX IF NOT EXISTS idx_ipo_applications_user_funding ON ipo_applications (user_id, funding_source_id);
CREATE INDEX IF NOT EXISTS idx_ipo_applications_user_created ON ipo_applications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ipos_status_dates ON ipos (status_id, open_date DESC);
CREATE INDEX IF NOT EXISTS idx_ipos_allotment_date_declared ON ipos (allotment_date, is_allotment_declared);
CREATE INDEX IF NOT EXISTS idx_allotment_checks_application_id ON allotment_checks (application_id);
CREATE INDEX IF NOT EXISTS idx_demat_accounts_user ON demat_accounts (user_id);
CREATE INDEX IF NOT EXISTS idx_funding_sources_user ON funding_sources (user_id);
CREATE INDEX IF NOT EXISTS idx_schedulers_is_active ON schedulers (is_active);
CREATE INDEX IF NOT EXISTS idx_schedulers_task_handler ON schedulers (task_handler);
CREATE INDEX IF NOT EXISTS idx_scheduler_logs_scheduler_id ON scheduler_logs (scheduler_id);
CREATE INDEX IF NOT EXISTS idx_scheduler_logs_status ON scheduler_logs (status);
CREATE INDEX IF NOT EXISTS idx_scheduler_logs_started_at ON scheduler_logs (started_at DESC);
