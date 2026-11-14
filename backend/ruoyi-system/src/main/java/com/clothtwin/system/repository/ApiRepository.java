package com.clothtwin.system.repository;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 轻量 JDBC 仓储：dev 用 H2、prod 用 MySQL，同一套 SQL。
 *
 * 查询结果统一把 snake_case 列名转成 camelCase，保证 /api 返回的 JSON 字段名
 * 与 server/index.mjs 的 Node MVP 逐字段一致（前端不需要改一行）。
 */
@Repository
public class ApiRepository {

    private final JdbcTemplate jdbc;

    public ApiRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Map<String, Object>> query(String sql, Object... args) {
        return jdbc.query(sql, (rs, n) -> row(rs), args);
    }

    public Map<String, Object> queryOne(String sql, Object... args) {
        List<Map<String, Object>> list = query(sql, args);
        return list.isEmpty() ? null : list.get(0);
    }

    public int update(String sql, Object... args) {
        return jdbc.update(sql, args);
    }

    private static Map<String, Object> row(ResultSet rs) throws SQLException {
        Map<String, Object> out = new LinkedHashMap<>();
        ResultSetMetaData md = rs.getMetaData();
        for (int i = 1; i <= md.getColumnCount(); i++) {
            out.put(camel(md.getColumnLabel(i)), rs.getObject(i));
        }
        return out;
    }

    static String camel(String raw) {
        StringBuilder b = new StringBuilder();
        boolean upperNext = false;
        for (char c : raw.toLowerCase(Locale.ROOT).toCharArray()) {
            if (c == '_') {
                upperNext = true;
            } else {
                b.append(upperNext ? Character.toUpperCase(c) : c);
                upperNext = false;
            }
        }
        return b.toString();
    }
}
