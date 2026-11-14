package com.clothtwin.common.exception;

/** 业务异常，由 framework 的全局处理器转成契约约定的 {@code {error: "..."}}。 */
public class BusinessException extends RuntimeException {

    private final int status;

    public BusinessException(int status, String message) {
        super(message);
        this.status = status;
    }

    public int status() {
        return status;
    }
}
