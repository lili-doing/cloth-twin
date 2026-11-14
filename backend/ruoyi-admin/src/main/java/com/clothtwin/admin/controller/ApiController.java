package com.clothtwin.admin.controller;

import com.clothtwin.admin.client.ThreeDClient;
import com.clothtwin.framework.security.AuthInterceptor;
import com.clothtwin.system.service.ApiService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.CompletableFuture;

/**
 * /api 契约实现，与 server/index.mjs 逐路径、逐字段对齐。
 * 前端 src/lib/api.ts 无需改动即可在 Node MVP(:8787) 与本服务(:8080) 之间切换。
 */
@RestController
@RequestMapping("/api")
public class ApiController {

    private final ApiService service;
    private final ThreeDClient threeD;

    public ApiController(ApiService service, ThreeDClient threeD) {
        this.service = service;
        this.threeD = threeD;
    }

    private static Map<String, Object> safe(Map<String, Object> body) {
        return body == null ? Map.of() : body;
    }

    private static String uid(HttpServletRequest request) {
        Object u = request.getAttribute(AuthInterceptor.USER_ATTR);
        if (u instanceof Map<?, ?> m && m.get("id") != null) {
            return String.valueOf(m.get("id"));
        }
        return "anon";
    }

    private static Map<String, Object> items(java.util.List<Map<String, Object>> list) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("items", list);
        return out;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("ok", true);
        out.put("ts", System.currentTimeMillis());
        return out;
    }

    @PostMapping("/auth/register")
    public ResponseEntity<Map<String, Object>> register(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = safe(body);
        Object u = b.get("username");
        Object p = b.get("password");
        return ResponseEntity.status(201).body(service.register(
                u == null ? null : String.valueOf(u), p == null ? null : String.valueOf(p)));
    }

    @PostMapping("/auth/login")
    public ResponseEntity<Map<String, Object>> login(@RequestBody(required = false) Map<String, Object> body) {
        Object u = safe(body).get("username");
        return ResponseEntity.ok(service.login(u == null ? null : String.valueOf(u)));
    }

    @GetMapping("/care/orders")
    public Map<String, Object> careOrders(HttpServletRequest request) {
        return items(service.careOrders(uid(request)));
    }

    @PostMapping("/care/orders")
    public ResponseEntity<Map<String, Object>> createCareOrder(
            HttpServletRequest request, @RequestBody(required = false) Map<String, Object> body) {
        return ResponseEntity.status(201).body(service.createCareOrder(uid(request), safe(body)));
    }

    @GetMapping("/resale/listings")
    public Map<String, Object> listings() {
        return items(service.listings());
    }

    @PostMapping("/resale/listings")
    public ResponseEntity<Map<String, Object>> createListing(
            HttpServletRequest request, @RequestBody(required = false) Map<String, Object> body) {
        return ResponseEntity.status(201).body(service.createListing(uid(request), safe(body)));
    }

    @GetMapping("/resale/trades")
    public Map<String, Object> trades() {
        return items(service.trades());
    }

    @PostMapping("/resale/trades")
    public ResponseEntity<Map<String, Object>> createTrade(
            HttpServletRequest request, @RequestBody(required = false) Map<String, Object> body) {
        return ResponseEntity.status(201).body(service.createTrade(uid(request), safe(body)));
    }

    @GetMapping("/models")
    public Map<String, Object> models() {
        return items(service.models());
    }

    @PostMapping("/models")
    public ResponseEntity<Map<String, Object>> createModel(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> model = service.createModel(safe(body));
        // 异步提交给 Python 3D 微服务；微服务不在线时保持 queued，主流程不受影响
        CompletableFuture.runAsync(() -> {
            Map<String, Object> job = threeD.submit(
                    String.valueOf(model.get("name")), String.valueOf(model.get("kind")));
            if (job != null && job.get("id") != null) {
                service.updateModelStatus(String.valueOf(model.get("id")), "submitted");
            }
        });
        return ResponseEntity.status(201).body(model);
    }
}
