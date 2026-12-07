DO $$
DECLARE
    v_lookup_id BIGINT;
BEGIN
    INSERT INTO lookups (code, display_name, description)
    VALUES ('USER_ROLES', 'User Roles', 'Access control roles for system users')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'USER', 'Standard User', 1),
        (v_lookup_id, 'ADMIN', 'System Administrator', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('IPO_TYPE', 'IPO Type', 'Market classification of the IPO issue')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'MAIN_BOARD', 'Main Board', 1),
        (v_lookup_id, 'SME', 'SME Board', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('IPO_STATUS', 'IPO Status', 'Lifecycle status of an IPO issue')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'UPCOMING', 'Upcoming', 1),
        (v_lookup_id, 'OPEN', 'Open', 2),
        (v_lookup_id, 'CLOSED', 'Closed', 3),
        (v_lookup_id, 'ALLOTTED', 'Allotted', 4),
        (v_lookup_id, 'LISTED', 'Listed', 5)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('SUBSCRIPTION_TYPE', 'Subscription Metric Type', 'Metric measurement basis for IPO subscription data')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'BY_SHARE', 'By Share Volume', 1),
        (v_lookup_id, 'BY_APPLICATION', 'By Application Headcount', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('SUBSCRIPTION_CATEGORY', 'Subscription Categories', 'Investor categories for subscription breakdown')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'QIB', 'Qualified Institutional Buyers', 1),
        (v_lookup_id, 'HNI', 'HNIs (Overall)', 2),
        (v_lookup_id, 'HNI_10_PLUS', 'HNIs (10L+)', 3),
        (v_lookup_id, 'HNI_2_TO_10', 'HNIs (2-10L)', 4),
        (v_lookup_id, 'RETAIL', 'Retail Individual Investors', 5),
        (v_lookup_id, 'EMPLOYEE', 'Employees', 6),
        (v_lookup_id, 'SHAREHOLDER', 'Shareholders', 7)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('ACCOUNT_HOLDER_TYPE', 'Account Holder Type', 'Ownership classification of Demat account')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'OWN', 'Self', 1),
        (v_lookup_id, 'FAMILY_FRIEND', 'Family / Friend', 2),
        (v_lookup_id, 'THIRD_PARTY', 'Third Party', 3)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('APPLICATION_TYPE', 'Application Type', 'Mode of IPO bid submission')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'NORMAL', 'Normal Application', 1),
        (v_lookup_id, 'THIRD_PARTY', 'Third Party Batch Application', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('APPLICATION_CATEGORY', 'Application Quota Category', 'Bidding quota category for the application')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'RETAIL', 'Retail', 1),
        (v_lookup_id, 'SHNI', 'Small HNI (2-10 Lakhs)', 2),
        (v_lookup_id, 'BHNI', 'Big HNI (10+ Lakhs)', 3),
        (v_lookup_id, 'SHAREHOLDER', 'Shareholder', 4)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('FUNDING_SOURCE_TYPE', 'Funding Source Type', 'Origin classification of funding account')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'EXISTING_INVESTOR', 'Existing Investor Demat Holder', 1),
        (v_lookup_id, 'OTHER_INVESTOR', 'Other Investor', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('FUNDING_METHOD', 'Funding Payment Method', 'Payment mechanism for ASBA/UPI IPO funding')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'UPI', 'UPI Autopay Mandate', 1),
        (v_lookup_id, 'NETBANKING', 'Net Banking ASBA', 2)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('BANK', 'Supported Banks', 'Banking institutions for funding sources')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'HDFC', 'HDFC Bank', 1),
        (v_lookup_id, 'SBI', 'State Bank of India', 2),
        (v_lookup_id, 'ICICI', 'ICICI Bank', 3),
        (v_lookup_id, 'AXIS', 'Axis Bank', 4),
        (v_lookup_id, 'KOTAK', 'Kotak Mahindra Bank', 5),
        (v_lookup_id, 'PNB', 'Punjab National Bank', 6),
        (v_lookup_id, 'BOB', 'Bank of Baroda', 7),
        (v_lookup_id, 'OTHER', 'Other Bank', 8)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('APPLICATION_STATUS', 'Application Status', 'Lifecycle status of an IPO bid')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'PENDING', 'Pending', 1),
        (v_lookup_id, 'ALLOTMENT', 'Alloted/Not Alloted', 2),
        (v_lookup_id, 'LISTED', 'Listed', 3),
        (v_lookup_id, 'SETTLED', 'Settled', 4),
        (v_lookup_id, 'CLOSED', 'Closed', 5)
    ON CONFLICT (lookup_id, code) DO UPDATE SET display_name = EXCLUDED.display_name, sort_order = EXCLUDED.sort_order;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('REFUND_STATUS', 'Refund Status', 'Status of unblocking/refund of bid funds')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'NOT_APPLICABLE', 'Not Applicable (Fully Allotted)', 1),
        (v_lookup_id, 'PENDING', 'Refund / Unblock Pending', 2),
        (v_lookup_id, 'RECEIVED', 'Refund / Unblock Received', 3)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    INSERT INTO lookups (code, display_name, description)
    VALUES ('SETTLEMENT_STATUS', 'Settlement Status', 'Settlement tracking between applicant and investor')
    ON CONFLICT (code) DO UPDATE SET display_name = EXCLUDED.display_name
    RETURNING id INTO v_lookup_id;

    INSERT INTO lookup_details (lookup_id, code, display_name, sort_order)
    VALUES 
        (v_lookup_id, 'NOT_REQUIRED', 'Not Required', 1),
        (v_lookup_id, 'PENDING', 'Settlement Pending', 2),
        (v_lookup_id, 'SETTLED', 'Settled', 3)
    ON CONFLICT (lookup_id, code) DO NOTHING;

    -- Configurations Seed Data (Registrar Portals)
    INSERT INTO configurations (reference_code, value, description)
    VALUES
        ('REGISTRAR_KFINTECH', '{"name":"Kfin Technologies Limited","url":"https://ipostatus.kfintech.com/"}', 'KFin Technologies Official IPO Allotment Portal'),
        ('REGISTRAR_LINK_INTIME', '{"name":"MUFG Intime India Private Limited - Link Intime","url":"https://in.mpms.mufg.com/Initial_Offer/public-issues.html"}', 'MUFG / Link Intime Official IPO Allotment Portal'),
        ('REGISTRAR_BIGSHARE', '{"name":"Bigshare Services Pvt Ltd","url":"https://ipo.bigshareonline.com/IPO_Status.html"}', 'Bigshare Services Official IPO Allotment Portal'),
        ('REGISTRAR_MAASHITLA', '{"name":"Maashitla Securities Private Limited","url":"https://maashitla.com/allotment-status/public-issues"}', 'Maashitla Securities Official IPO Allotment Portal'),
        ('REGISTRAR_PURVA', '{"name":"Purva Sharegistry India Pvt Ltd","url":"https://www.purvashare.com/investor-service/ipo-query"}', 'Purva Sharegistry Official IPO Allotment Portal'),
        ('REGISTRAR_CAMEO', '{"name":"Cameo Corporate Services Limited","url":"https://cameoindia.com/"}', 'Cameo Corporate Services Official IPO Allotment Portal'),
        ('REGISTRAR_MUDRA', '{"name":"Mudra RTA Ventures Private Limited","url":"https://www.mudrarta.com/ipo.php"}', 'Mudra RTA Ventures Official IPO Allotment Portal'),
        ('REGISTRAR_MAS', '{"name":"Mas Services Limited","url":"https://www.masserv.com/opt.asp"}', 'Mas Services Official IPO Allotment Portal'),
        ('REGISTRAR_SKYLINE', '{"name":"Skyline Financial Services Private Ltd","url":"https://www.skylinerta.com/ipo.php"}', 'Skyline Financial Services Official IPO Allotment Portal'),
        ('REGISTRAR_INTEGRATED', '{"name":"Integrated Registry Management Services Private Limited","url":"https://www.integratedregistry.in/RegistrarsToSTA.aspx?OD=1"}', 'Integrated Registry Management Official IPO Allotment Portal'),
        ('REGISTRAR_PORTALS', '[{"code":"REGISTRAR_KFINTECH","name":"Kfin Technologies Limited","url":"https://ipostatus.kfintech.com/"},{"code":"REGISTRAR_LINK_INTIME","name":"MUFG Intime India Private Limited - Link Intime","url":"https://in.mpms.mufg.com/Initial_Offer/public-issues.html"},{"code":"REGISTRAR_BIGSHARE","name":"Bigshare Services Pvt Ltd","url":"https://ipo.bigshareonline.com/IPO_Status.html"},{"code":"REGISTRAR_MAASHITLA","name":"Maashitla Securities Private Limited","url":"https://maashitla.com/allotment-status/public-issues"},{"code":"REGISTRAR_PURVA","name":"Purva Sharegistry India Pvt Ltd","url":"https://www.purvashare.com/investor-service/ipo-query"},{"code":"REGISTRAR_CAMEO","name":"Cameo Corporate Services Limited","url":"https://cameoindia.com/"},{"code":"REGISTRAR_MUDRA","name":"Mudra RTA Ventures Private Limited","url":"https://www.mudrarta.com/ipo.php"},{"code":"REGISTRAR_MAS","name":"Mas Services Limited","url":"https://www.masserv.com/opt.asp"},{"code":"REGISTRAR_SKYLINE","name":"Skyline Financial Services Private Ltd","url":"https://www.skylinerta.com/ipo.php"},{"code":"REGISTRAR_INTEGRATED","name":"Integrated Registry Management Services Private Limited","url":"https://www.integratedregistry.in/RegistrarsToSTA.aspx?OD=1"}]', 'Consolidated registry of all official IPO registrar allotment portals and links'),
        ('IPO_DETAILS_PROVIDER', 'https://www.ipopremium.in', 'IPO details provider'),
        ('GMP_DETAILS_PROVIDER', 'https://www.ipopremium.in', 'GMP details provider'),
        ('SUBSCRIPTION_DETAILS_PROVIDER', 'https://www.ipopremium.in', 'Subscription details provider'),
        ('LISTING_GAIN_DETAILS_PROVIDER', 'https://www.ipopremium.in', 'Listing gain details provider'),
        ('CURRENT_PRICE_DETAILS_PROVIDER', 'https://www.ipopremium.in', 'Current market price details provider')
    ON CONFLICT (reference_code) DO NOTHING;

    -- schedulers

    INSERT INTO schedulers (name, description, task_handler, cron_expression, timezone, is_active, is_running, max_retries)
    VALUES
    ('fetch_listing_gain', 'Mon-to-Fri 9:20 to 10:00 AM every 5 min check for IPO listing price and percentage', 'fetchListingGain', '20-59/5 9 * * 1-5', 'Asia/Kolkata', FALSE, FALSE, 0),
    ('update_ipo_gmp', 'Runs at 8th minute of every Hour and updates Grey Market Premium (GMP) prices and percentages for non-LISTED IPOs', 'updateIpoGmp', '8 * * * *', 'Asia/Kolkata', FALSE, FALSE, 0),
    ('fetch_upcoming_ipos', 'Fetches upcoming IPOs from configured details provider (IPO Premium) at 01:04 AM daily', 'fetchUpcomingIpos', '4 1 * * *', 'Asia/Kolkata', FALSE, FALSE, 2),
    ('daily_ipo_status_update', 'Daily update of IPO status (OPEN, CLOSED, LISTED) based on issue dates at 00:02 AM', 'updateIpoStatus', '2 0 * * *', 'Asia/Kolkata', TRUE, FALSE, 2),
    ('update_subscription_details', 'Fetch and update IPO subscription breakup details every 30 minutes at 12th and 42th minute for OPEN IPOs', 'updateSubscriptionDetails', '12,42 * * * *', 'Asia/Kolkata', FALSE, FALSE, 0),
    ('check_allotment_out_status', 'Checks if IPO allotment has been declared on registrar portal every 10 min between 8 PM and next days 3AM.', 'checkAllotmentOutStatus', '*/10 0-2,20-23 * * *', 'Asia/Kolkata', TRUE, FALSE, 2);

END $$;
