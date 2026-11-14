# ClothTwin 主平台后端（RuoYi 风格分层）

按 `FRAMEWORK_MIGRATION.md` 的混合微服务方案落地的骨架：**没有引入 RuoYi-Vue 整包**，
而是保留它的模块划分与契约约定，用 Spring Boot 3.1.5 / Java 17 自建，
因此仓库干净、本地零安装即可启动，生产只需换数据源。

## 模块

| 模块 | 职责 |
|---|---|
| `ruoyi-common` | `R<T>` 统一响应、`BusinessException` |
| `ruoyi-framework` | CORS、Bearer 解析（`AuthInterceptor`）、全局异常 → `{error: ...}` |
| `ruoyi-system` | `ApiRepository`（JdbcTemplate）、`ApiService`（洗护 / 二手 / 模型业务） |
| `ruoyi-admin` | 启动类、`ApiController`（`/api/*`）、`ThreeDClient`、配置与建表脚本 |

## 与 Node MVP 的契约一致性

`server/index.mjs`（:8787）与本服务（:8080）是**同一个 `/api` 契约的两种实现**：

| 方法 | 路径 | 返回 |
|---|---|---|
| GET | `/api/health` | `{ok, ts}` |
| POST | `/api/auth/register` · `/api/auth/login` | `{token, user}` |
| GET / POST | `/api/care/orders` | `{items:[...]}` / 订单对象 |
| GET / POST | `/api/resale/listings` | `{items:[...]}` / 商品对象 |
| GET / POST | `/api/resale/trades` | `{items:[...]}` / 交易对象 |
| GET / POST | `/api/models` | `{items:[...]}` / 模型任务 |

字段名（`userId / sellerId / createdAt / items`）逐字段一致，前端 `src/lib/api.ts` 不需要改。
`ApiRepository` 把 JDBC 的 snake_case 列名统一转成 camelCase 来保证这一点。

> 唯一扩展：listing 多了可选 `payload` 字段，前端把完整 `SecondhandItem` 序列化写入，
> 列表页 GET 后原样还原，从而实现「发布 → 商品流可见」的闭环。Node MVP 会忽略多余字段。

## 本地启动（无需 MySQL / Redis / Docker）

```bash
cd backend
mvn -B -DskipTests package
java -jar ruoyi-admin/target/ruoyi-admin-1.0.0.jar \
  --spring.profiles.active=dev --server.port=8080
curl http://localhost:8080/api/health
```

`dev` profile 使用 H2 内存库（`jdbc:h2:mem:clothtwin;MODE=MySQL`），
`schema.sql` 自动建表，进程重启数据清空；H2 控制台在 `/h2-console`。

**必须显式带 `--server.port=8080`**：本机某些运行环境会注入随机 `SERVER_PORT`，
Spring Boot 的外部属性优先级高于 `application.yml`，不带参数时会绑到随机端口并启动失败。
Dockerfile 的 ENTRYPOINT 里也已写死端口。

## 生产

`application-prod.yml` 用环境变量指向 MySQL 与 Redis；`docker-compose.yml` 提供完整编排。
Redis 目前只是配置占位（本骨架未引入 `spring-boot-starter-data-redis`），
接 RuoYi 的会话/缓存时再启用。

## 3D 生成链路

`POST /api/models` 落库后异步调用 `ThreeDClient` → Python 3D 微服务 `:9000/3d/jobs`；
调用成功把任务状态从 `queued` 改成 `submitted`，微服务不在线则保持 `queued` 并静默降级，
主业务不受影响。这是「RuoYi ↔ Python 微服务」解耦的落点。
