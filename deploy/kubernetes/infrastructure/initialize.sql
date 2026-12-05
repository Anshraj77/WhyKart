\set ON_ERROR_STOP on
\getenv app_password WHYKART_DB_PASSWORD
CREATE ROLE whykart LOGIN PASSWORD :'app_password';
CREATE DATABASE whykart OWNER whykart;
\connect whykart
CREATE EXTENSION IF NOT EXISTS vector;
