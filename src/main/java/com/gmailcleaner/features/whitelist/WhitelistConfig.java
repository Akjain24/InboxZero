package com.gmailcleaner.features.whitelist;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/**
 * Configuration of VIP senders, trusted domains, protected subject keywords,
 * and built-in guards (starred / Primary tab) for {@link WhitelistShieldService}.
 */
public record WhitelistConfig(
        boolean protectStarred,
        boolean protectPrimary,
        List<String> vipSenders,
        List<String> vipDomains,
        List<String> protectedKeywords) {

    public WhitelistConfig {
        vipSenders = normalizeSenders(vipSenders);
        vipDomains = normalizeDomains(vipDomains);
        protectedKeywords = normalizeKeywords(protectedKeywords);
    }

    /**
     * Default minimal shield that protects starred emails.
     */
    public static WhitelistConfig starredOnly() {
        return new WhitelistConfig(true, false, List.of(), List.of(), List.of());
    }

    public static Builder builder() {
        return new Builder();
    }

    /**
     * Builds the Gmail negative search operators representing all active protections.
     */
    public String buildExclusionQuery() {
        List<String> tokens = new ArrayList<>();
        if (protectStarred) {
            tokens.add("-is:starred");
        }
        if (protectPrimary) {
            tokens.add("-category:primary");
        }
        for (String sender : vipSenders) {
            tokens.add("-from:" + sender);
        }
        for (String domain : vipDomains) {
            tokens.add("-from:@" + domain);
        }
        for (String keyword : protectedKeywords) {
            boolean hasWhitespace = keyword.chars().anyMatch(Character::isWhitespace);
            tokens.add(hasWhitespace ? "-subject:\"" + keyword + "\"" : "-subject:" + keyword);
        }
        return String.join(" ", tokens);
    }

    /**
     * Combines a base Gmail search query with the shield's exclusion operators.
     */
    public String applyTo(String baseQuery) {
        if (baseQuery == null || baseQuery.isBlank()) {
            throw new IllegalArgumentException("baseQuery must not be blank");
        }
        String trimmed = baseQuery.trim();
        String exclusions = buildExclusionQuery();
        return exclusions.isEmpty() ? trimmed : trimmed + " " + exclusions;
    }

    private static List<String> normalizeSenders(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String entry : raw) {
            if (entry == null || entry.isBlank()) {
                throw new IllegalArgumentException("VIP sender must not be blank");
            }
            String email = entry.trim().toLowerCase(Locale.ROOT);
            int atIdx = email.indexOf('@');
            if (atIdx <= 0 || atIdx == email.length() - 1 || email.chars().anyMatch(Character::isWhitespace)) {
                throw new IllegalArgumentException("Invalid VIP sender email: " + entry);
            }
            normalized.add(email);
        }
        return List.copyOf(normalized);
    }

    private static List<String> normalizeDomains(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String entry : raw) {
            if (entry == null || entry.isBlank()) {
                throw new IllegalArgumentException("VIP domain must not be blank");
            }
            String domain = entry.trim().toLowerCase(Locale.ROOT);
            while (domain.startsWith("@")) {
                domain = domain.substring(1);
            }
            if (domain.isEmpty()
                    || !domain.contains(".")
                    || domain.startsWith(".")
                    || domain.endsWith(".")
                    || domain.chars().anyMatch(Character::isWhitespace)) {
                throw new IllegalArgumentException("Invalid VIP domain: " + entry);
            }
            normalized.add(domain);
        }
        return List.copyOf(normalized);
    }

    private static List<String> normalizeKeywords(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        Set<String> normalized = new LinkedHashSet<>();
        for (String entry : raw) {
            if (entry == null || entry.isBlank()) {
                throw new IllegalArgumentException("Protected keyword must not be blank");
            }
            String keyword = entry.trim().replace("\"", "");
            if (keyword.isBlank()) {
                throw new IllegalArgumentException("Protected keyword must not be blank");
            }
            normalized.add(keyword);
        }
        return List.copyOf(normalized);
    }

    public static final class Builder {
        private boolean protectStarred = true;
        private boolean protectPrimary = false;
        private final List<String> vipSenders = new ArrayList<>();
        private final List<String> vipDomains = new ArrayList<>();
        private final List<String> protectedKeywords = new ArrayList<>();

        public Builder protectStarred(boolean protectStarred) {
            this.protectStarred = protectStarred;
            return this;
        }

        public Builder protectPrimary(boolean protectPrimary) {
            this.protectPrimary = protectPrimary;
            return this;
        }

        public Builder addSender(String sender) {
            this.vipSenders.add(Objects.requireNonNull(sender, "sender must not be null"));
            return this;
        }

        public Builder addSenders(List<String> senders) {
            Objects.requireNonNull(senders, "senders must not be null");
            this.vipSenders.addAll(senders);
            return this;
        }

        public Builder addDomain(String domain) {
            this.vipDomains.add(Objects.requireNonNull(domain, "domain must not be null"));
            return this;
        }

        public Builder addDomains(List<String> domains) {
            Objects.requireNonNull(domains, "domains must not be null");
            this.vipDomains.addAll(domains);
            return this;
        }

        public Builder addKeyword(String keyword) {
            this.protectedKeywords.add(Objects.requireNonNull(keyword, "keyword must not be null"));
            return this;
        }

        public Builder addKeywords(List<String> keywords) {
            Objects.requireNonNull(keywords, "keywords must not be null");
            this.protectedKeywords.addAll(keywords);
            return this;
        }

        public WhitelistConfig build() {
            return new WhitelistConfig(
                    protectStarred,
                    protectPrimary,
                    vipSenders,
                    vipDomains,
                    protectedKeywords
            );
        }
    }
}
