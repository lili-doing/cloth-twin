package com.clothtwin.admin;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/** 主平台启动入口；显式扫描 com.clothtwin 以纳入 common/framework/system 三个模块。 */
@SpringBootApplication(scanBasePackages = "com.clothtwin")
public class ClothTwinApplication {

    public static void main(String[] args) {
        SpringApplication.run(ClothTwinApplication.class, args);
    }
}
