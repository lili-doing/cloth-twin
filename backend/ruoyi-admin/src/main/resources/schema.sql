-- ClothTwin /api 契约的建表脚本。H2(dev) 与 MySQL(prod) 共用，
-- 全部 IF NOT EXISTS，重复启动安全。字段与 server/index.mjs 的内存对象一一对应。
CREATE TABLE IF NOT EXISTS ct_user (
  id            VARCHAR(64) PRIMARY KEY,
  username      VARCHAR(64) NOT NULL,
  password_hash VARCHAR(128),
  created_at    BIGINT
);

CREATE TABLE IF NOT EXISTS care_order (
  id         VARCHAR(64) PRIMARY KEY,
  user_id    VARCHAR(64),
  item       VARCHAR(255),
  service    VARCHAR(64),
  status     VARCHAR(32),
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS resale_listing (
  id         VARCHAR(64) PRIMARY KEY,
  seller_id  VARCHAR(64),
  title      VARCHAR(255),
  price      DECIMAL(12, 2),
  status     VARCHAR(32),
  payload    VARCHAR(12000),
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS resale_trade (
  id         VARCHAR(64) PRIMARY KEY,
  buyer_id   VARCHAR(64),
  listing_id VARCHAR(64),
  status     VARCHAR(32),
  created_at BIGINT
);

CREATE TABLE IF NOT EXISTS model_job (
  id         VARCHAR(64) PRIMARY KEY,
  name       VARCHAR(255),
  kind       VARCHAR(32),
  status     VARCHAR(32),
  created_at BIGINT
);
