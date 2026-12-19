/**
 * Reduce a saved phone number to the 10-digit Indian mobile number, or null
 * if it can't be one. Older records were saved as "+91 88286 90277",
 * "09876543210" and so on, and gluing "91" in front of those made a link
 * WhatsApp couldn't open.
 */
export const normalizeIndianPhone = (phone: string | null | undefined): string | null => {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
};

// If the number is unusable, still open WhatsApp with the message ready so
// the person can pick the contact themselves, instead of a dead link.
export const buildWhatsAppLink = (phone: string, message: string): string => {
  const number = normalizeIndianPhone(phone);
  const text = encodeURIComponent(message);
  return number ? `https://wa.me/91${number}?text=${text}` : `https://wa.me/?text=${text}`;
};

export const buildCallLink = (phone: string): string => {
  const number = normalizeIndianPhone(phone);
  return number ? `tel:+91${number}` : `tel:${(phone ?? '').replace(/[^\d+]/g, '')}`;
};

export const buildRenewalWhatsApp = (phone: string, name: string, daysLeft: number, isExpired: boolean): string => {
  const message = isExpired
    ? `Hi ${name}! 👋 Your gym membership expired ${Math.abs(daysLeft)} days ago. Please renew to continue your fitness journey! - FitnessWynk`
    : `Hi ${name}! 👋 Your gym membership expires in ${daysLeft} days. Let me know if you want to renew via UPI or Cash. Thanks! - FitnessWynk`;
  return buildWhatsAppLink(phone, message);
};

export const buildEnquiryWhatsApp = (phone: string, name: string): string => {
  const message = `Hello ${name}, thank you for your enquiry at FitnessWynk! How can we help you join? - FitnessWynk`;
  return buildWhatsAppLink(phone, message);
};

export const buildMemberWhatsApp = (phone: string, name: string, expiryFormatted: string): string => {
  const message = `Hello ${name}, your membership at FitnessWynk expires on ${expiryFormatted}. Please pay to renew! - FitnessWynk`;
  return buildWhatsAppLink(phone, message);
};

export const buildBirthdayWhatsApp = (phone: string, name: string, gymName: string): string => {
  const message = `Happy Birthday ${name}! 🎂🎉\n\nWishing you a fantastic year ahead — full of strength, energy and PRs. 💪\n\nThe whole team at ${gymName} is celebrating with you today!`;
  return buildWhatsAppLink(phone, message);
};

export const buildConsentReminderWhatsApp = (phone: string, name: string, gymName: string): string => {
  const message = `Hi ${name}! 👋 Just a quick reminder — we still need your signed consent form on file at ${gymName}. Please drop by the desk on your next visit, it takes a minute. Thanks!`;
  return buildWhatsAppLink(phone, message);
};
