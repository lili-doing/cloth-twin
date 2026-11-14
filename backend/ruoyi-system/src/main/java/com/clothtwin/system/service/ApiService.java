package com.clothtwin.system.service;

import com.clothtwin.common.exception.BusinessException;
import com.clothtwin.system.repository.ApiRepository;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 业务层。所有字段与状态码对齐 server/index.mjs，
 * 因此 Node MVP 与 Java 主平台可以作为同一个 /api 契约的两种实现互换。
 */
@Service
public class ApiService {

    private final ApiRepository repo;

    public ApiService(ApiRepository repo) {
        this.repo = repo;
    }

    private static String id() {
        return UUID.randomUUID().toString();
    }

    private static String token(String id, String username) {
        String raw = id + ":" + username;
        return Base64.getUrlEncoder().withoutPadding()
                .encodeToString(raw.getBytes(StandardCharsets.UTF_8));
    }

    private static String str(Map<String, Object> body, String key, String fallback) {
        Object v = body.get(key);
        return v == null ? fallback : String.valueOf(v);
    }

    // ---- 用户 / 鉴权 ----

    public Map<String, Object> register(String username, String password) {
        if (username == null || username.isBlank() || password == null || password.isBlank()) {
            throw new BusinessException(400, "username & password required");
        }
        String id = id();
        repo.update("INSERT INTO ct_user (id, username, password_hash, created_at) VALUES (?,?,?,?)",
                id, username, Integer.toHexString(password.hashCode()), System.currentTimeMillis());
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", id);
        user.put("username", username);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("token", token(id, username));
        out.put("user", user);
        return out;
    }

    public Map<String, Object> login(String username) {
        if (username == null || username.isBlank()) {
            throw new BusinessException(400, "username required");
        }
        Map<String, Object> found = repo.queryOne(
                "SELECT id, username FROM ct_user WHERE username = ?", username);
        String id;
        if (found == null) {
            id = id();
            repo.update("INSERT INTO ct_user (id, username, password_hash, created_at) VALUES (?,?,?,?)",
                    id, username, "", System.currentTimeMillis());
        } else {
            id = String.valueOf(found.get("id"));
        }
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", id);
        user.put("username", username);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("token", token(id, username));
        out.put("user", user);
        return out;
    }

    // ---- 洗护 ----

    public List<Map<String, Object>> careOrders(String userId) {
        if (userId == null || userId.equals("anon")) {
            return repo.query("SELECT * FROM care_order ORDER BY created_at DESC");
        }
        return repo.query(
                "SELECT * FROM care_order WHERE user_id = ? OR user_id = 'anon' ORDER BY created_at DESC",
                userId);
    }

    public Map<String, Object> createCareOrder(String userId, Map<String, Object> body) {
        String id = id();
        long now = System.currentTimeMillis();
        repo.update("INSERT INTO care_order (id, user_id, item, service, status, created_at) VALUES (?,?,?,?,?,?)",
                id, userId, str(body, "item", ""), str(body, "service", ""), "pending", now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("userId", userId);
        out.put("item", str(body, "item", ""));
        out.put("service", str(body, "service", ""));
        out.put("status", "pending");
        out.put("createdAt", now);
        return out;
    }

    // ---- 二手转卖 ----

    public List<Map<String, Object>> listings() {
        return repo.query("SELECT * FROM resale_listing ORDER BY created_at DESC");
    }

    public Map<String, Object> createListing(String sellerId, Map<String, Object> body) {
        String id = id();
        long now = System.currentTimeMillis();
        double price = 0;
        Object p = body.get("price");
        if (p instanceof Number n) {
            price = n.doubleValue();
        } else if (p != null) {
            try {
                price = Double.parseDouble(String.valueOf(p));
            } catch (NumberFormatException ignored) {
                price = 0;
            }
        }
        // payload 由前端 JSON.stringify 后原样存，GET 时原样返回，后端不解析
        String payload = str(body, "payload", "");
        repo.update("INSERT INTO resale_listing (id, seller_id, title, price, status, payload, created_at) VALUES (?,?,?,?,?,?,?)",
                id, sellerId, str(body, "title", ""), price, "open", payload, now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("sellerId", sellerId);
        out.put("title", str(body, "title", ""));
        out.put("price", price);
        out.put("status", "open");
        out.put("payload", payload);
        out.put("createdAt", now);
        return out;
    }

    public List<Map<String, Object>> trades() {
        return repo.query("SELECT * FROM resale_trade ORDER BY created_at DESC");
    }

    public Map<String, Object> createTrade(String buyerId, Map<String, Object> body) {
        String id = id();
        long now = System.currentTimeMillis();
        repo.update("INSERT INTO resale_trade (id, buyer_id, listing_id, status, created_at) VALUES (?,?,?,?,?)",
                id, buyerId, str(body, "listingId", ""), "created", now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("buyerId", buyerId);
        out.put("listingId", str(body, "listingId", ""));
        out.put("status", "created");
        out.put("createdAt", now);
        return out;
    }

    // ---- 3D 模型 ----

    public List<Map<String, Object>> models() {
        return repo.query("SELECT * FROM model_job ORDER BY created_at DESC");
    }

    public Map<String, Object> createModel(Map<String, Object> body) {
        String id = id();
        long now = System.currentTimeMillis();
        repo.update("INSERT INTO model_job (id, name, kind, status, created_at) VALUES (?,?,?,?,?)",
                id, str(body, "name", "未命名"), str(body, "kind", "garment"), "queued", now);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("id", id);
        out.put("name", str(body, "name", "未命名"));
        out.put("kind", str(body, "kind", "garment"));
        out.put("status", "queued");
        out.put("createdAt", now);
        return out;
    }

    public void updateModelStatus(String id, String status) {
        repo.update("UPDATE model_job SET status = ? WHERE id = ?", status, id);
    }
}
