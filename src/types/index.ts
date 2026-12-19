// Member (from Member.kt)
export interface Member {
  id: string;            // UUID
  name: string;
  phoneNumber: string;   // Raw 10-digit, e.g. "9876543210"
  planName: string;      // "Monthly Cardio"
  batch: string;         // "6-7 AM"
  startDate: number;     // epoch ms
  expiryDate: number;    // epoch ms — CRITICAL for color coding
  durationLabel: string; // "1 Month", "3 Months"
  notes: string;
  dueAmount: number;     // 0 = fully paid
  status: 'active' | 'on_hold' | 'cancelled' | 'inactive';
  cancellationNote: string | null;
  cancellationDate: number | null;

  // ── Optional profile ───────────────────────────────────────────────────────
  // Never required to save a member. Each one earns its keep somewhere in the
  // app: birthdays drive the wish card, the handle drives Instagram tagging,
  // the referral credits the referrer, consent drives the chase list.

  /** 1-31. Always set together with birthMonth, or both null. */
  birthDay: number | null;
  /** 1-12. */
  birthMonth: number | null;
  /** Optional even when day/month are known — plenty of members skip the year. */
  birthYear: number | null;
  /** Bare handle, no '@' and no URL. Normalised on save. */
  instagramHandle: string | null;
  /** Set when the referrer is on the roster; null for an outside referral. */
  referredByMemberId: string | null;
  /** Set whenever a referral was recorded, whether or not they are a member. */
  referredByName: string | null;
  consentFormSigned: boolean;
  /** Stamped the moment consent is ticked on. */
  consentSignedAt: number | null;
}

/** A member with a birthday, resolved against the current year. */
export interface MemberBirthday {
  id: string;
  name: string;
  phoneNumber: string;
  instagramHandle: string | null;
  birthDay: number;
  birthMonth: number;
  birthYear: number | null;
  /** Whole days until this year's birthday. 0 = today. */
  daysAway: number;
  /** Age they are turning, or null when the birth year is unknown. */
  turningAge: number | null;
}

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

export interface MemberReminder {
  id: string;
  memberId: string;
  reminderDate: number;
  reminderNote: string;
  isCompleted: boolean;
}

// Payment (from Payment.kt)
export interface Payment {
  id: string;
  memberId: string;
  memberName: string;    // Denormalized
  amount: number;        // INR integer
  paymentMode: 'Cash' | 'UPI';
  planName: string;
  batch: string;
  startDate: number;
  endDate: number;
  notes: string;
  timestamp: number;     // epoch ms
  isEdited?: boolean;
  /** Epoch ms an owner cancelled it (e.g. a double entry). Cancelled payments
   *  stay visible, crossed out, and never count in any total. */
  cancelledAt?: number | null;
  cancelledBy?: string;
  cancelReason?: string;
  /** Set when an owner said "not a double"; such payments are never flagged. */
  duplicateCheckedAt?: number | null;
  /** Only on Finances lists. 'likely': another payment has the same member,
   *  amount and plan start date. 'check': same member and amount, logged
   *  minutes apart, different start date. */
  doubleFlag?: 'likely' | 'check' | null;
}

// Attendance (from Attendance.kt)
export interface Attendance {
  id: string;
  memberId: string;
  memberName: string;
  date: number;          // Midnight epoch ms (day-normalized)
  isPresent: boolean;
}

// Expense (from Expense data class)
export interface Expense {
  id: string;
  title: string;         // "Rent", "Equipment"
  amount: number;
  date: number;          // epoch ms
  notes: string;
  category: string;      // "General" default
}

export interface ScheduledExpense {
  id: string;
  title: string;
  amount: number;
  category: string;
  frequency: string;
  notes: string;
  next_due_date: number; // epoch ms
  active: boolean;
}

// Enquiry (from Enquiry data class)

/** Pipeline stage. One value at a time — a lead is never in two places. */
export type EnquiryStatus =
  | 'new'
  | 'contacted'
  | 'followup'
  | 'trial_booked'
  | 'trial_attended'
  | 'converted'
  | 'lost';

/** How likely they are to join — Sumeet's judgement, separate from the stage. */
export type LeadQuality = 'hot' | 'warm' | 'cold';

export const ENQUIRY_STATUS_LABELS: Record<EnquiryStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  followup: 'Follow-up',
  trial_booked: 'Trial Booked',
  trial_attended: 'Trial Attended',
  converted: 'Converted',
  lost: 'Lost',
};

export const LEAD_QUALITY_LABELS: Record<LeadQuality, string> = {
  hot: 'Hot',
  warm: 'Warm',
  cold: 'Cold',
};

export const ENQUIRY_SOURCES = [
  'Instagram',
  'Google',
  'Referral',
  'Walk-in',
  'Local Advertisement',
  'Old Member / Renewal',
  'Other',
] as const;

export const LOST_REASONS = [
  'Too expensive',
  'Joined elsewhere',
  'Too far',
  'Not interested',
  'No response',
  'Other',
] as const;

export interface EnquiryRemark {
  id: string;
  enquiryId: string;
  note: string;
  createdAt: number;
}

export interface Enquiry {
  id: string;
  name: string;
  phoneNumber: string;
  planOfInterest: string;
  notes: string;
  /** Mirror of status === 'converted'. Kept in sync for backward compatibility. */
  isConverted: boolean;
  /** Row creation time. Enquiry Date is what the UI shows. */
  timestamp: number;
  location?: string;
  source?: string;

  status: EnquiryStatus;
  leadQuality?: LeadQuality;
  enquiryDate: number;

  /** Only meaningful when source === 'Referral'. */
  referredByMemberId?: string;
  referredByName?: string;

  trialBooked: boolean;
  trialDate?: number;
  trialTime?: string;
  trialAttended?: boolean;

  lastContactDate?: number;
  nextFollowupDate?: number;
  expectedJoiningDate?: number;
  convertedDate?: number;

  lostReason?: string;
  lostNote?: string;
  lostDate?: number;

  /** Newest entry from enquiry_remarks, joined in for the card. */
  latestRemark?: string;
  latestRemarkDate?: number;
  remarkCount: number;
}

// Announcement
export interface Announcement {
  id: string;
  title: string;
  message: string;
  targetGroup: 'All' | 'Active' | 'Expired';
}

// GymSettings (from GymSettings data class)
export interface GymSettings {
  gymName: string;           // "FitnessWynk Gym"
  upiId: string;
  qrCodeUrl: string;
  availablePlans: string[];  // ["Monthly Cardio", "Yearly", ...]
  batches: string[];         // ["6-7 AM", "7-8 AM", ...]
  durations: string[];       // ["1 Month", "3 Months", "1 Year"]
  enableSmartEntry: boolean;
}

// Task (for Jira-style tracking)
export interface Task {
  id: string;
  title: string;
  description: string;
  assignee: string;          // Name of the staff/trainer
  status: 'TODO' | 'IN_PROGRESS' | 'DONE';
  priority: 'LOW' | 'MEDIUM' | 'HIGH';
  dueDate: number | null;    // epoch ms or null
  timestamp: number;         // Created at epoch ms
}
