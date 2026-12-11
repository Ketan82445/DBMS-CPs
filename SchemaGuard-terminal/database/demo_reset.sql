-- SchemaGuard Demo Reset Script
-- Removes all demo baseline and migrated tables so demo_target.sql can recreate a clean v1 state.

DROP TABLE IF EXISTS order_notes CASCADE;
DROP TABLE IF EXISTS audit_logs CASCADE;
DROP TABLE IF EXISTS order_items CASCADE;
DROP TABLE IF EXISTS orders CASCADE;
DROP TABLE IF EXISTS products CASCADE;
DROP TABLE IF EXISTS customers CASCADE;
DROP TABLE IF EXISTS categories CASCADE;
DROP TABLE IF EXISTS suppliers CASCADE;
DROP TABLE IF EXISTS legacy_logs CASCADE;
