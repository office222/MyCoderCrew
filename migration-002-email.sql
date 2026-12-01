-- Only for an isolated database created using the earlier accounts checkpoint.
-- For a NEW database, use schema.sql instead. Do not run both.
ALTER TABLE cc_users ADD COLUMN verified_at DATETIME NULL;
CREATE TABLE cc_email_tokens (
 token_hash CHAR(64) PRIMARY KEY,
 user_id CHAR(36) NOT NULL,
 purpose ENUM('verify','reset') NOT NULL,
 expires_at DATETIME NOT NULL,
 FOREIGN KEY(user_id) REFERENCES cc_users(id) ON DELETE CASCADE,
 INDEX(user_id,purpose), INDEX(expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
