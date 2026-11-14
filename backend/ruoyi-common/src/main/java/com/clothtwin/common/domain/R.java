package com.clothtwin.common.domain;

/**
 * RuoYi 风格统一响应体。
 *
 * 注意：/api/* 为兼容 Node MVP（server/index.mjs）的既有契约，成功时仍返回裸 JSON，
 * 不包这一层；R 供后续标准接口与内部服务返回使用。
 */
public record R<T>(int code, String msg, T data) {

    public static <T> R<T> ok(T data) {
        return new R<>(200, "ok", data);
    }

    public static <T> R<T> fail(int code, String msg) {
        return new R<>(code, msg, null);
    }
}
