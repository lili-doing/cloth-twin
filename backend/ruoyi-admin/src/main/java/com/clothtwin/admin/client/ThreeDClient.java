package com.clothtwin.admin.client;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestTemplate;

import java.util.Map;

/**
 * RuoYi 主平台 → Python 3D 微服务的 HTTP 客户端。
 *
 * 微服务不可用时降级：不抛异常、模型任务保持 queued，主平台照常可用。
 * 这保证 3D 生成链路与主业务解耦（FRAMEWORK_MIGRATION.md 第二节）。
 */
@Component
public class ThreeDClient {

    private final RestTemplate rest;
    private final String baseUrl;

    public ThreeDClient(@Value("${clothtwin.3d.url:http://localhost:9000}") String baseUrl) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(1500);
        factory.setReadTimeout(3000);
        this.rest = new RestTemplate(factory);
        this.baseUrl = baseUrl;
    }

    public Map<String, Object> submit(String name, String kind) {
        try {
            @SuppressWarnings("unchecked")
            Map<String, Object> out = rest.postForObject(
                    baseUrl + "/3d/jobs",
                    Map.of("name", name == null ? "" : name, "kind", kind == null ? "garment" : kind),
                    Map.class);
            return out;
        } catch (Exception e) {
            return null;
        }
    }
}
