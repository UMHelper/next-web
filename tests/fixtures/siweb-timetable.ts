// Synthetic samples in the format the legacy UM_Course_Timetable_Helper parsed
// (`CODE (SEC)`). Not real student data.
export const SIWEB_TIMETABLE_SAMPLE = [
  "Student Information",
  "Name\tLEONG KIT YEE",
  "Student ID\tDC123456",
  "Programme\tBachelor of Science in Computer Science",
  "Timetable for 2026/2027 Semester 2",
  "Course\tTitle\tDay\tTime\tVenue",
  "CISC3001 (001)\tSoftware Engineering\tMON\t09:00-10:15\tE11-1001",
  "CISC3001 (001)\tSoftware Engineering\tTHU\t09:00-10:15\tE11-1001",
  "GEST1000 (002)\tGlobal Citizenship\tSAT\t09:00-12:00\tE22-3001",
  "ecom1001 (003)\tPrinciples of Economics\tTUE\t14:00-15:15\tE21-2001",
  "Email\tdc123456@um.edu.mo",
].join("\n");

export const SIWEB_SAMPLE_PAIRS = [
  { courseCode: "CISC3001", section: "001" },
  { courseCode: "GEST1000", section: "002" },
  { courseCode: "ECOM1001", section: "003" },
];

export const LEGACY_FORMAT_SAMPLE = [
  "CISC1001/002 (001)",
  "ACCT1000/004",
  "GEST101 (005)",
  "MATH1010",
].join("\n");