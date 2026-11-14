package com.clothtwin.framework.security;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Map;

/**
 * 解析 Node MVP 同款 Bearer token（Base64URL 的 "id:username"）。
 *
 * 与 server/index.mjs::authUser 保持一致：未带 token 时视为匿名，不拦截请求，
 * 由业务层决定归属。生产接 RuoYi 时这里替换为 Spring Security + JWT。
 */
@Component
public class AuthInterceptor implements HandlerInterceptor {

    public static final String USER_ATTR = "ctUser";

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        String header = request.getHeader("Authorization");
        if (header != null && header.startsWith("Bearer ")) {
            try {
                String raw = new String(
                        Base64.getUrlDecoder().decode(header.substring(7)),
                        StandardCharsets.UTF_8);
                int sep = raw.indexOf(':');
                if (sep > 0) {
                    request.setAttribute(USER_ATTR, Map.of(
                            "id", raw.substring(0, sep),
                            "username", raw.substring(sep + 1)));
                }
            } catch (IllegalArgumentException ignored) {
                // 非法 token 按匿名处理，不抛异常（与 Node MVP 一致）
            }
        }
        return true;
    }
}
