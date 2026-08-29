package com.rentit.controller;

import com.rentit.exception.BusinessException;
import com.rentit.service.CloudinaryService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

@Slf4j
@RestController
@RequestMapping("/api/upload")
@RequiredArgsConstructor
public class FileUploadController {

    private static final Set<String> ALLOWED_MIME_TYPES = Set.of(
        "image/jpeg",
        "image/png",
        "image/webp",
        "application/pdf"
    );

    private static final Set<String> ALLOWED_FOLDERS = Set.of(
        "general",
        "listings",
        "avatars",
        "disputes",
        "kyc",
        "documents",
        "profiles"
    );

    private static final long MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB

    private final CloudinaryService cloudinaryService;

    @PostMapping("/single")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> uploadSingle(@RequestParam("file") MultipartFile file, 
                                        @RequestParam(value = "folder", defaultValue = "general") String folder) {
        validateFile(file);
        String safeFolder = sanitizeFolder(folder);
        try {
            String url = cloudinaryService.uploadFile(file, safeFolder);
            return ResponseEntity.ok(Map.of("url", url));
        } catch (IOException e) {
            log.error("Upload failed: {}", e.getMessage());
            return ResponseEntity.internalServerError().body(Map.of("error", "Upload failed: " + e.getMessage()));
        }
    }

    @PostMapping("/multiple")
    @PreAuthorize("isAuthenticated()")
    public ResponseEntity<?> uploadMultiple(@RequestParam("files") MultipartFile[] files,
                                          @RequestParam(value = "folder", defaultValue = "listings") String folder) {
        if (files == null || files.length == 0) {
            return ResponseEntity.badRequest().body(Map.of("error", "No files provided"));
        }
        for (MultipartFile file : files) {
            validateFile(file);
        }
        String safeFolder = sanitizeFolder(folder);
        List<String> urls = new ArrayList<>();
        try {
            for (MultipartFile file : files) {
                if (!file.isEmpty()) {
                    urls.add(cloudinaryService.uploadFile(file, safeFolder));
                }
            }
            return ResponseEntity.ok(Map.of("urls", urls));
        } catch (IOException e) {
            log.error("Multiple upload failed: {}", e.getMessage());
            return ResponseEntity.internalServerError().body(Map.of("error", "Some uploads failed: " + e.getMessage()));
        }
    }

    private void validateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw BusinessException.badRequest("File cannot be empty");
        }
        if (file.getSize() > MAX_FILE_SIZE) {
            throw BusinessException.badRequest("File size exceeds 10MB limit");
        }
        String contentType = file.getContentType();
        if (contentType == null || !ALLOWED_MIME_TYPES.contains(contentType.toLowerCase())) {
            throw BusinessException.badRequest("Unsupported file type. Allowed formats: JPEG, PNG, WEBP, PDF");
        }
    }

    private String sanitizeFolder(String folder) {
        if (folder == null || folder.isBlank()) {
            return "general";
        }
        String sanitized = folder.trim().toLowerCase().replaceAll("[^a-z0-9_-]", "");
        if (sanitized.isBlank() || !ALLOWED_FOLDERS.contains(sanitized)) {
            return "general";
        }
        return sanitized;
    }
}
