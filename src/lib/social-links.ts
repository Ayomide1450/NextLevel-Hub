// Central place for every social profile URL used in the email footer (and
// anywhere else that needs one later). Accounts don't exist yet — each
// defaults to the homepage rather than "#" or a dead link, so the icon is
// never literally broken in the meantime. Update via env vars once real
// profiles exist; nothing else needs to change.
const SITE_URL = "https://www.nextlevelhub.xyz";

export const SOCIAL_LINKS = {
  x: process.env.SOCIAL_X_URL || SITE_URL,
  linkedin: process.env.SOCIAL_LINKEDIN_URL || SITE_URL,
  instagram: process.env.SOCIAL_INSTAGRAM_URL || SITE_URL,
  facebook: process.env.SOCIAL_FACEBOOK_URL || SITE_URL,
} as const;
