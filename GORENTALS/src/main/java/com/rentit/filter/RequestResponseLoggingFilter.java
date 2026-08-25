package com.rentit.filter;

import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.io.IOException;

/**
 * Logs all incoming requests and outgoing responses for security audit
 */
@Component
public class RequestResponseLoggingFilter extends OncePerRequestFilter {

    private static final Logger logger = LoggerFactory.getLogger(RequestResponseLoggingFilter.class);

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain filterChain)
            throws ServletException, IOException {

        // Log incoming request (sanitized to prevent CRLF log injection)
        String method = sanitizeLog(request.getMethod());
        String path = sanitizeLog(request.getRequestURI());
        String clientIp = sanitizeLog(getClientIp(request));

        logger.info("METHOD: {} | PATH: {} | REMOTE_IP: {}", method, path, clientIp);

        // Continue filter chain
        filterChain.doFilter(request, response);

        // Log response status
        logger.info("RESPONSE_STATUS: {} | PATH: {}", response.getStatus(), path);
    }

    private String sanitizeLog(String input) {
        if (input == null) return "null";
        return input.replaceAll("[\r\n]", "_");
    }

    private String getClientIp(HttpServletRequest request) {
        String xForwardedFor = request.getHeader("X-Forwarded-For");
        if (xForwardedFor != null && !xForwardedFor.isEmpty()) {
            return xForwardedFor.split(",")[0].trim();
        }
        return request.getRemoteAddr();
    }
}
