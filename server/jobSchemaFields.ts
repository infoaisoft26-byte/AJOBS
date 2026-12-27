/**
 * JobPosting JSON-LD fields derived only from what is stored on the job.
 * Anything that cannot be read with certainty returns undefined and is left out.
 */

const text = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") return String(value).trim();
  if (Array.isArray(value)) return value.map(text).filter(Boolean).join(", ");
  return "";
};

const toNumber = (value: unknown): number =>
  value === undefined || value === null || String(value).trim() === "" ? Number.NaN : Number(value);

// Accepts "2", "1 - 4", "3+ years", "2 to 5 yrs", "6 months", "Minimum 2 years".
const EXPERIENCE =
  /^(?:min(?:imum)?\.?\s*|at least\s+)?(\d+(?:\.\d+)?)\s*\+?\s*(?:(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*\+?\s*)?(years?|yrs?|months?)?(?:\s+(?:of\s+)?(?:experience|exp))?$/i;
const NO_EXPERIENCE = /^(?:freshers?(?: only)?|no experience(?: required)?|no requirements)$/i;

export function experienceRequirements(job: any) {
  const label = text(job.experienceRequirements) || text(job.experienceRequired) || text(job.experience);
  const min = toNumber(job.minimumExperience);
  const max = toNumber(job.maximumExperience);
  let months: number | undefined;

  if (min > 0) months = Math.round(min * 12);
  // A lone 0 can be an untouched form value, so it needs a real upper bound.
  else if (min === 0 && max > 0) return "no requirements";
  else if (NO_EXPERIENCE.test(label)) return "no requirements";
  else {
    const found = label.match(EXPERIENCE);
    if (found) {
      const low = Number(found[1]);
      if (low === 0 && Number(found[2]) > 0) return "no requirements";
      if (low > 0) months = Math.round(/^month/i.test(found[3] || "") ? low : low * 12);
    }
  }

  return months ? { "@type": "OccupationalExperienceRequirements", monthsOfExperience: months } : undefined;
}

const POSTGRADUATE =
  /\b(?:post[\s-]*graduat(?:e|es|ion)|master'?s?|mba|mca|m\.\s?tech|mtech|m\.\s?com|mcom|m\.\s?sc|msc|pgdm)\b/gi;
const BACHELOR =
  /\b(?:graduat(?:e|es|ion)|bachelor'?s?|b\.\s?tech|btech|b\.\s?e\b|b\.\s?com|bcom|b\.\s?sc|bsc|bba|bca|b\.\s?a\b)/i;
const HIGH_SCHOOL = /(?:\b(?:12th|hsc|high school|higher secondary|intermediate)\b|10\s*\+\s*2)/i;
// Wording that changes the meaning of a level named next to it.
const UNCERTAIN = /\b(?:not|preferred|optional|pursuing|under[\s-]*graduat\w*|dropout)\b/i;

export function educationRequirements(job: any) {
  const value =
    text(job.educationRequirements) || text(job.minimumQualification) || text(job.qualification) || text(job.education);
  if (!value) return undefined;
  if (/^(?:no requirements|no (?:formal )?(?:education|qualification)(?: required)?)$/i.test(value)) return "no requirements";
  if (UNCERTAIN.test(value)) return undefined;

  const levels: string[] = [];
  if (HIGH_SCHOOL.test(value)) levels.push("high school");
  const withoutPostgraduate = value.replace(POSTGRADUATE, " ");
  if (BACHELOR.test(withoutPostgraduate)) levels.push("bachelor degree");
  if (withoutPostgraduate !== value) levels.push("postgraduate degree");

  const credentials = levels.map((credentialCategory) => ({
    "@type": "EducationalOccupationalCredential",
    credentialCategory,
  }));
  return credentials.length > 1 ? credentials : credentials[0];
}

const REGIONS = [
  "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chhattisgarh", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jharkhand", "Karnataka", "Kerala", "Madhya Pradesh", "Maharashtra", "Manipur",
  "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana",
  "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal", "Andaman and Nicobar Islands", "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Jammu and Kashmir", "Ladakh", "Lakshadweep", "Puducherry",
];
const region = (value: string) => REGIONS.find((name) => name.toLowerCase() === value.trim().toLowerCase());

export function postalAddress(job: any): Record<string, string> | undefined {
  const location = text(job.location);
  // Only "City (State)" or "City, State", optionally followed by ", India".
  const found = location.replace(/,\s*India\s*$/i, "").match(/^([^,()/|]+?)\s*(?:\(\s*([^()]+?)\s*\)|,\s*([^,()]+))$/);
  const locationRegion = found ? region(found[2] || found[3]) : undefined;
  const locality = text(job.city) || (locationRegion ? found![1].trim() : location);
  if (!locality) return undefined;

  const country = text(job.countryCode) || text(job.country) || "IN";
  const address: Record<string, string> = { "@type": "PostalAddress", addressLocality: locality, addressCountry: country };
  if (text(job.streetAddress)) address.streetAddress = text(job.streetAddress);
  const addressRegion = text(job.state) || locationRegion;
  if (addressRegion) address.addressRegion = addressRegion;
  const postalCode = text(job.postalCode) || text(job.pincode) || text(job.pinCode);
  const indian = /^(?:in|india)$/i.test(country);
  if (postalCode && (!indian || /^[1-9]\d{2}\s?\d{3}$/.test(postalCode))) address.postalCode = postalCode;
  return address;
}

const UNITS: Record<string, string> = {
  HOUR: "HOUR", HOURLY: "HOUR", DAY: "DAY", DAILY: "DAY", WEEK: "WEEK", WEEKLY: "WEEK",
  MONTH: "MONTH", MONTHLY: "MONTH", YEAR: "YEAR", YEARLY: "YEAR", ANNUAL: "YEAR", ANNUALLY: "YEAR",
  PA: "YEAR", PER_ANNUM: "YEAR",
};

export function baseSalary(job: any) {
  const min = toNumber(job.minimumSalary);
  const max = toNumber(job.maximumSalary);
  const unitText = UNITS[text(job.salaryPeriod || job.salaryUnitText).toUpperCase().replace(/[\s-]+/g, "_")];
  if (!unitText || !(min > 0 || max > 0) || (min > 0 && max > 0 && min > max)) return undefined;
  return {
    "@type": "MonetaryAmount",
    currency: (text(job.salaryCurrency) || "INR").toUpperCase(),
    value: {
      "@type": "QuantitativeValue",
      ...(min > 0 ? { minValue: min } : {}),
      ...(max > 0 ? { maxValue: max } : {}),
      unitText,
    },
  };
}
