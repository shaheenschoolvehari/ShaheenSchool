"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/contexts/AuthContext";
import { notify } from "@/app/utils/notify";

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function getPktTodayStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getPktYearMonth(): { year: number; month: number; day: number } {
  const [y, m, d] = getPktTodayStr().split("-").map(Number);
  return { year: y, month: m, day: d };
}

interface PendingAdjustment {
  adjustment_id: number;
  head_id?: number | null;
  head_name: string;
  amount: number;
  reason?: string | null;
  target_month?: number | null;
  target_year?: number | null;
  target_first_name?: string | null;
  target_last_name?: string | null;
}

interface MonthlySlipSummary {
  slip_id: number;
  month: number;
  year: number;
  total_amount: number;
  paid_amount: number;
  status: string;
  is_family_slip?: boolean;
  academic_year_id?: number | null;
}

interface AdmissionPayment {
  payment_id: number;
  amount_paid: number;
  discount_amount: number;
  annual_amount_paid?: number;
  annual_discount_amount?: number;
  payment_date: string;
  payment_method: string;
  received_by?: string;
  reference_no?: string;
  notes?: string;
}

interface FeeHeadOption {
  head_id: number;
  head_name: string;
  head_type?: string;
  default_amount?: number;
}

interface SameMonthRow {
  head_id: string;
  custom_head_name: string;
  billed_amount: string;
  received_amount: string;
  note: string;
}

interface NextMonthRow {
  head_id: string;
  custom_head_name: string;
  amount: string;
  target_month: number;
  target_year: number;
  note: string;
}

interface ClassPlanHead {
  head_id: number;
  head_name: string;
  head_type?: string;
  default_amount: number;
  suggested_amount: number;
}

interface Ledger {
  ledger_id: number;
  student_id: number;
  family_id?: string | null;
  family_members_count?: number;
  first_name: string;
  last_name: string;
  admission_no: string;
  father_name: string;
  father_phone?: string;
  student_mobile: string;
  monthly_fee: number;
  class_id?: number;
  class_name: string;
  section_id?: number;
  section_name: string;
  total_amount: number;
  paid_amount: number;
  discount_amount?: number;
  remaining_amount: number;
  status: "unpaid" | "partial" | "paid";
  annual_total?: number;
  annual_paid?: number;
  annual_discount?: number;
  annual_remaining?: number;
  annual_status?: "unpaid" | "partial" | "paid";
  annual_billed_slip_id?: number | null;
  annual_slip_month?: number | null;
  annual_slip_year?: number | null;
  annual_slip_status?: string | null;
  pending_adjustments?: PendingAdjustment[];
  monthly_slips?: MonthlySlipSummary[];
  has_generated_slips_in_class?: boolean;
  active_billing_period?: { month: number; year: number };
  next_coming_period?: { month: number; year: number };
  admission_period?: { month: number; year: number } | null;
  is_admission_month_closed?: boolean;
  wallet_summary?: { advance_balance: number; opb_remaining: number };
  class_plan_name?: string | null;
  class_plan_heads?: ClassPlanHead[];
  admission_date: string;
  last_payment_date?: string | null;
  last_payment_id?: number | null;
  academic_year_id?: number;
  academic_year_name?: string;
  is_active_year?: boolean;
  student_status?: string;
}

interface Stats {
  unpaid_count: string;
  partial_count: string;
  paid_count: string;
  total_billed: string;
  total_collected: string;
  total_outstanding: string;
  annual_unpaid_count?: string;
  annual_partial_count?: string;
  annual_paid_count?: string;
  annual_billed?: string;
  annual_collected?: string;
  annual_outstanding?: string;
}

interface PaymentForm {
  amount_paid: string;
  discount_amount: string;
  annual_amount_paid: string;
  annual_discount_amount: string;
  payment_method: string;
  received_by: string;
  reference_no: string;
  notes: string;
  payment_date: string;
}

const API = process.env.NEXT_PUBLIC_API_URL || "https://shaheenschool.onrender.com";

interface SchoolInfo {
  school_name: string;
  school_address: string;
  phone_number: string;
  school_phone2: string;
  school_phone3: string;
  school_logo_url: string;
}

export default function AdmissionFeePage() {
  const router = useRouter();
  const { user, hasPermission } = useAuth();
  const [ledgers, setLedgers] = useState<Ledger[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState(""); // '' = unpaid+partial (default)
  const [classes, setClasses] = useState<{ class_id: number; class_name: string }[]>([]);
  const [selectedClass, setSelectedClass] = useState<string>("all");
  const [academicYears, setAcademicYears] = useState<{ id: number; year_name: string; is_active: boolean }[]>([]);
  const [selectedAcademicYear, setSelectedAcademicYear] = useState<string>("all");
  const [activeYear, setActiveYear] = useState<{ id: number; year_name: string; is_active: boolean } | null>(null);
  const [search, setSearch] = useState("");


  // Payment Modal
  const [showPayModal, setShowPayModal] = useState(false);
  const [selectedLedger, setSelectedLedger] = useState<Ledger | null>(null);
  const [payForm, setPayForm] = useState<PaymentForm>({
    amount_paid: "",
    payment_method: "cash",
    received_by: "",
    reference_no: "",
    notes: "",
    payment_date: getPktTodayStr(),
    discount_amount: "",
    annual_amount_paid: "",
    annual_discount_amount: "",
  });
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState("");
  const [paySuccess, setPaySuccess] = useState("");
  const [ledgerPayments, setLedgerPayments] = useState<AdmissionPayment[]>([]);
  const [loadingLedgerHistory, setLoadingLedgerHistory] = useState(false);

  // Fee Heads & Admission-Time Same-Month / Next-Month Collection States (mirroring Collect page 5f788e1c)
  const [feeHeads, setFeeHeads] = useState<FeeHeadOption[]>([]);
  const [monthlyMode, setMonthlyMode] = useState<"none" | "same_month" | "next_month" | "both">("none");
  const [sameTargetMonth, setSameTargetMonth] = useState<number>(() => getPktYearMonth().month);
  const [sameTargetYear, setSameTargetYear] = useState<number>(() => getPktYearMonth().year);
  const [sameMonthRows, setSameMonthRows] = useState<SameMonthRow[]>([]);
  const [nextMonthRows, setNextMonthRows] = useState<NextMonthRow[]>([]);

  const [school, setSchool] = useState<SchoolInfo>({
    school_name: "",
    school_address: "",
    phone_number: "",
    school_phone2: "",
    school_phone3: "",
    school_logo_url: "",
  });

  useEffect(() => {
    fetch(`${API}/academic/years`).then(r => r.json()).then(data => {
      if (Array.isArray(data)) {
        setAcademicYears(data);
        const active = data.find(y => y.is_active);
        if (active) {
          setActiveYear(active);
          setSelectedAcademicYear(active.id.toString());
        }
      }
    }).catch(() => {});
    fetch(`${API}/academic/active-year`).then(r => r.json()).then(data => {
      if (data && data.id) {
        setActiveYear(data);
        setSelectedAcademicYear(prev => (prev === 'all' || !prev) ? data.id.toString() : prev);
      }
    }).catch(() => {});

    fetch(`${API}/fee-heads/active`).then(r => r.json()).then(data => {
      if (Array.isArray(data)) {
        setFeeHeads(data);
      }
    }).catch(() => {});

    fetch(`${API}/settings`)
      .then((r) => r.json())
      .then((data: any) => {
        if (data && typeof data === "object" && !Array.isArray(data)) {
          const getLogo = (raw?: string) => {
            const baseUrl = API.replace(/\/+$/, "");
            if (!raw || !raw.trim()) return `${baseUrl}/icon.png`;
            const s = raw.trim();
            if (s.startsWith("data:") || s.startsWith("http://") || s.startsWith("https://")) return s;
            return `${baseUrl}/${s.replace(/^\/+/, "")}`;
          };
          setSchool({
            school_name: data.school_name || "",
            school_address: data.address || "",
            phone_number: data.contact_number || "",
            school_phone2: "",
            school_phone3: "",
            school_logo_url: getLogo(data.logo_url),
          });
        }
      })
      .catch(() => { });
  }, []);

  useEffect(() => {
    fetchData();
  }, [filterStatus, selectedClass, selectedAcademicYear]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterStatus) params.append("status", filterStatus);
      if (selectedClass && selectedClass !== "all") params.append("class_id", selectedClass);
      if (selectedAcademicYear && selectedAcademicYear !== "all") params.append("academic_year_id", selectedAcademicYear);
      const q = params.toString() ? `?${params.toString()}` : "";
      const r = await fetch(`${API}/fee-slips/admission-fees${q}`);
      const data = await r.json();
      setLedgers(data.ledgers || []);
      setStats(data.stats || null);
      if (Array.isArray(data.classes) && data.classes.length > 0) {
        setClasses(data.classes);
      }
      if (Array.isArray(data.years) && data.years.length > 0) {
        setAcademicYears(data.years);
      }
      if (data.active_year) {
        setActiveYear(data.active_year);
      }
    } catch {
    } finally {
      setLoading(false);
    }
  };

  const openReceiptWindow = (
    ledger: Ledger,
    receivingAmt: number,
    discountAmt: number,
    submissionDate: string,
    prevPaid: number,
    paymentId?: number,
    sameMonthItems: { head_name: string; billed_amount: number; received_amount: number }[] = [],
    nextMonthItems: { head_name: string; amount: number; target_month: number; target_year: number }[] = [],
    prevDiscount: number = 0,
    annualReceivingAmt: number = 0,
    annualDiscountAmt: number = 0
  ) => {
    const escStr = (text: unknown): string => {
      return String(text ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    };

    const total = parseFloat(ledger.total_amount as any) || 0;
    const prevPaidVal = parseFloat(prevPaid as any) || 0;
    const prevDiscVal = parseFloat(prevDiscount as any) || 0;
    const currDiscVal = parseFloat(discountAmt as any) || 0;
    const totalDiscount = prevDiscVal + currDiscVal;
    const recVal = parseFloat(receivingAmt as any) || 0;
    const annTotal = parseFloat(ledger.annual_total as any) || 0;
    const annPrevPaid = parseFloat(ledger.annual_paid as any) || 0;
    const annPrevDisc = parseFloat(ledger.annual_discount as any) || 0;
    const annRecVal = parseFloat(annualReceivingAmt as any) || 0;
    const annDiscVal = parseFloat(annualDiscountAmt as any) || 0;
    const annNetBeforeCurr = Math.max(0, annTotal - annPrevPaid - annPrevDisc);
    const annRemainingAfter = Math.max(0, annNetBeforeCurr - annRecVal - annDiscVal);

    const sameMonthBilledSum = sameMonthItems.reduce((s, it) => s + (parseFloat(it.billed_amount as any) || 0), 0);
    const sameMonthRecSum = sameMonthItems.reduce((s, it) => s + (parseFloat(it.received_amount as any) || 0), 0);

    const admNetPayable = Math.max(0, total - prevPaidVal - totalDiscount);
    const balance = Math.max(0, admNetPayable - recVal);
    const fmtMoney = (n: number) => `${Number(n || 0).toLocaleString("en-PK")}/-`;
    const fmtD = (d: string | Date | null) => {
      if (!d) return "\u2014";
      try {
        if (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d.trim())) {
          const parts = d.trim().split("-");
          return `${parts[2]}-${parts[1]}-${parts[0]}`;
        }
        const dt = new Date(d);
        return new Intl.DateTimeFormat("en-GB", {
          timeZone: "Asia/Karachi",
          day: "2-digit",
          month: "2-digit",
          year: "numeric",
        }).format(dt).replace(/\//g, "-");
      } catch {
        return String(d);
      }
    };
    const zeroPad = (n: number) => String(n).padStart(5, "0");

    const stuName = `${ledger.first_name || ""} ${ledger.last_name || ""}`.trim() || "—";
    const studentBody = `<tr>
      <td>${escStr(stuName)}</td>
      <td>${escStr((ledger.father_name || "").trim())}</td>
      <td>${escStr((ledger.class_name || "").trim())}</td>
    </tr>`;

    let srNo = 0;
    let feeRows = "";

    if (total > 0) {
      srNo++;
      feeRows += `<tr>
        <td>${srNo}</td>
        <td>Admission Fee</td>
        <td>${fmtMoney(total)}</td>
      </tr>`;
    }

    if (prevPaidVal > 0) {
      srNo++;
      feeRows += `<tr>
        <td>${srNo}</td>
        <td>Previous Admission Credit</td>
        <td>- ${fmtMoney(prevPaidVal)}</td>
      </tr>`;
    }
    if (totalDiscount > 0) {
      srNo++;
      feeRows += `<tr>
        <td>${srNo}</td>
        <td>Admission Discount</td>
        <td>- ${fmtMoney(totalDiscount)}</td>
      </tr>`;
    }
    if (annTotal > 0 || annRecVal > 0) {
      srNo++;
      feeRows += `<tr>
        <td>${srNo}</td>
        <td>Annual Fee / Fund${annPrevPaid > 0 ? ` (Net Rem)` : ""}</td>
        <td>${fmtMoney(annTotal > 0 ? Math.max(0, annTotal - annPrevPaid - annPrevDisc - annDiscVal) : annRecVal)}</td>
      </tr>`;
    }
    for (const sm of sameMonthItems) {
      const bAmt = parseFloat(sm.billed_amount as any) || 0;
      const rAmt = parseFloat(sm.received_amount as any) || 0;
      if (bAmt <= 0 && rAmt <= 0) continue;
      srNo++;
      feeRows += `<tr>
        <td>${srNo}</td>
        <td>${escStr(sm.head_name || "Monthly Fee")} (This Month)</td>
        <td>${fmtMoney(bAmt > 0 ? bAmt : rAmt)}</td>
      </tr>`;
    }

    const annPayableThisTime = Math.max(0, annNetBeforeCurr - annDiscVal);
    const netTotalPayable = admNetPayable + annPayableThisTime + (sameMonthBilledSum > 0 ? sameMonthBilledSum : sameMonthRecSum);
    const netReceivingAmt = recVal + annRecVal + sameMonthRecSum;
    const netBalance = Math.max(0, balance + annRemainingAfter + Math.max(0, sameMonthBilledSum - sameMonthRecSum));

    srNo++;
    feeRows += `<tr class="subtotal-row">
      <td>${srNo}</td>
      <td>Total Payable</td>
      <td>${fmtMoney(netTotalPayable)}</td>
    </tr>`;

    feeRows += `<tr class="divider-row">
      <td colspan="2">Receiving Amount</td>
      <td>${fmtMoney(netReceivingAmt)}</td>
    </tr>`;

    feeRows += `<tr class="bold-row">
      <td colspan="2">Remaining Balance</td>
      <td>${fmtMoney(netBalance)}</td>
    </tr>`;

    if (nextMonthItems.length > 0) {
      const nextListText = nextMonthItems
        .map(n => `${escStr(n.head_name)} Rs ${Number(n.amount || 0).toLocaleString("en-PK")} (${MONTHS[(n.target_month - 1) % 12]?.slice(0, 3)} ${n.target_year})`)
        .join("; ");
      feeRows += `<tr>
        <td colspan="3" style="text-align:left;font-size:6.8pt;"><strong>Next Month Scheduled:</strong> ${nextListText}</td>
      </tr>`;
    }

    const phoneParts: string[] = [];
    if (school.phone_number) {
      phoneParts.push(...school.phone_number.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
    }
    if (school.school_phone2) {
      phoneParts.push(...school.school_phone2.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
    }
    if (school.school_phone3) {
      phoneParts.push(...school.school_phone3.split(/[\/,;]+/).map(p => p.trim()).filter(Boolean));
    }
    const phones = phoneParts.length > 0
      ? phoneParts.join(" ; ")
      : "0300-7730141 ; 0308-7696430 ; 067-3366383";

    const logoUrl = school.school_logo_url || "";
    const rawSchoolName = (school.school_name || "Shaheen English Model School\nVehari").trim();
    let schoolNameFormatted = escStr(rawSchoolName);
    if (schoolNameFormatted.includes("\n")) {
      schoolNameFormatted = schoolNameFormatted.split("\n").join("<br>");
    } else if (/Vehari$/i.test(schoolNameFormatted)) {
      schoolNameFormatted = schoolNameFormatted.replace(/\s+(Vehari)$/i, "<br>$1");
    }
    const schoolAddress = school.school_address || "83/M Madina Colony Vehari";

    const logoImgHtml = logoUrl
      ? `<img src="${escStr(logoUrl)}" alt="Logo" style="width:16mm;height:16mm;max-width:100%;max-height:100%;object-fit:contain;display:block;" />`
      : "";

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Admission Fee Receipt</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  html {
    margin: 0;
    padding: 0;
    width: 80mm;
    max-width: 80mm;
    background: #fff;
  }
  body {
    margin: 0 auto;
    padding: 1.5mm 5.5mm;
    width: 80mm;
    max-width: 80mm;
    font-family: Arial, Helvetica, sans-serif;
    font-weight: 400;
    color: #000;
    background: #fff;
    text-rendering: geometricPrecision;
  }
  .voucher {
    width: 100%;
    padding: 1.5px;
    box-sizing: border-box;
    border: 2px solid #000;
    border-radius: 3.5mm;
    background: #fff;
  }
  .voucher-inner {
    width: 100%;
    padding: 2.4mm 1.8mm;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    border: 1.2px solid #000;
    border-radius: 2.8mm;
    background: #fff;
  }

  .header { display: flex; align-items: center; gap: 2.2mm; margin-bottom: 2mm; }
  .logo-box { width: 16mm; height: 16mm; flex-shrink: 0; display: flex; align-items: center; justify-content: center; }
  .logo-box.empty { border: 1.4px solid #000; border-radius: 2mm; }
  .school-name { font-size: 10.5pt; font-weight: 700; line-height: 1.22; text-transform: uppercase; color: #000; }

  .address-block { text-align: center; font-size: 8pt; font-weight: 400; margin-bottom: 1.2mm; line-height: 1.32; color: #000; }
  .address-block p { margin: 0; }
  hr { border: 0; border-top: 1.5px dashed #000; margin: 1.5mm 0; }
  .voucher-title { text-align: center; font-size: 10.5pt; font-weight: 700; text-transform: uppercase; margin: 1mm 0; letter-spacing: 0.4px; color: #000; }

  .info { font-size: 8pt; font-weight: 400; margin-bottom: 2mm; line-height: 1.45; color: #000; }
  .info-row { display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; white-space: nowrap; font-size: 6.8pt; margin-bottom: 0.6mm; width: 100%; }
  .info-row .voucher-no { flex-shrink: 0; white-space: nowrap; }
  .info-row .admission-no { flex-shrink: 0; white-space: nowrap; text-align: right; padding-right: 0.5mm; }
  .info-row2 { margin-bottom: 0.6mm; }
  .info strong { font-weight: 700; }

  .section-label { font-size: 9pt; font-weight: 700; margin: 2.8mm 0 1mm; color: #000; }

  table { width: 100%; border-collapse: collapse; font-size: 8pt; font-weight: 400; margin-bottom: 2.8mm; table-layout: fixed; word-wrap: break-word; color: #000; }
  th, td { border: 1.3px solid #000; padding: 1.2mm 0.9mm; text-align: center; color: #000; }
  th { font-weight: 700; }

  .students th:nth-child(1), .students td:nth-child(1) { text-align: left; }
  .students th:nth-child(2), .students td:nth-child(2) { text-align: left; }

  .details th:nth-child(1), .details td:nth-child(1) { width: 12%; }
  .details th:nth-child(2), .details td:nth-child(2) { text-align: left; }
  .details th:nth-child(3), .details td:nth-child(3) { text-align: right; }
  .details tr.subtotal-row td { font-weight: 700; }
  .details tr.divider-row td { font-weight: 700; border-top: 2px solid #000; }
  .details tr.bold-row td { font-weight: 700; }
  .details tr.divider-row td:first-child,
  .details tr.bold-row td:first-child { text-align: left; }

  .thank-you { text-align: center; font-size: 9.5pt; font-weight: 700; margin-top: 2.8mm; margin-bottom: 2mm; color: #000; }
  .spacer { flex-grow: 1; }

  .dev-branding {
    margin-top: 2.2mm;
    padding-top: 1.8mm;
    border-top: 1.2px dashed #000;
    text-align: center;
    font-size: 5.8pt;
    font-weight: 400;
    line-height: 1.38;
    letter-spacing: 0;
    color: #000;
  }
  .dev-branding .dev-title {
    margin: 0 0 0.6mm 0;
    font-weight: 400;
  }
  .dev-branding .dev-title strong {
    font-weight: 700;
    letter-spacing: 0.1px;
  }
  .dev-branding .dev-website {
    margin: 0 0 0.4mm 0;
    font-size: 7pt;
    font-weight: 400;
    letter-spacing: 0;
  }
  .dev-branding .dev-contact {
    margin: 0;
    font-size: 7.8pt;
    font-weight: 700;
    letter-spacing: 0;
  }

  .no-print { margin-top: 4mm; text-align: center; padding-bottom: 6mm; }
  .print-btn {
    display: inline-block;
    padding: 7px 18px;
    font-size: 9pt;
    font-weight: bold;
    font-family: Arial, sans-serif;
    background: #000;
    color: #fff;
    border: none;
    border-radius: 4px;
    cursor: pointer;
  }
  .print-btn:hover { background: #333; }

  @media print {
    @page { size: 80mm auto; margin: 0; }
    html {
      width: 80mm !important;
      max-width: 80mm !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #fff !important;
    }
    body {
      width: 80mm !important;
      max-width: 80mm !important;
      margin: 0 !important;
      padding: 1.5mm 5.5mm !important;
      background: #fff !important;
      color: #000 !important;
      text-rendering: geometricPrecision !important;
    }
    .no-print { display: none !important; }
  }
</style>
</head>
<body>
  <div class="voucher">
    <div class="voucher-inner">
      <div class="header">
        <div class="logo-box${logoUrl ? "" : " empty"}">
          ${logoImgHtml}
        </div>
        <div class="school-name">${schoolNameFormatted}</div>
      </div>
      <div class="address-block">
        <p>${escStr(schoolAddress)}</p>
        <p>${escStr(phones)}</p>
      </div>
      <hr><div class="voucher-title">Admission Fee Receipt</div><hr>
      <div class="info">
        <div class="info-row">
          <div class="voucher-no">Voucher No: <strong><u>${zeroPad(paymentId || ledger.ledger_id)}</u></strong></div>
          <div class="admission-no">Admission No: <strong><u>${escStr(ledger.admission_no || "\u2014")}</u></strong></div>
        </div>
        <div class="info-row2">Fee Submission Date: <strong><u>${fmtD(submissionDate)}</u></strong></div>
      </div>

      <div class="section-label">Students Details</div>
      <table class="students">
        <thead><tr><th>Student Name</th><th>Father Name</th><th>Class</th></tr></thead>
        <tbody>${studentBody}</tbody>
      </table>

      <div class="section-label">Fee Details</div>
      <table class="details">
        <thead><tr><th>Sr.#</th><th>Fee Description</th><th>Amount</th></tr></thead>
        <tbody>${feeRows}</tbody>
      </table>

      <div class="thank-you">Thank You</div>
      <div class="spacer"></div>

      <div class="dev-branding">
        <p class="dev-title">Software Designed &amp; Developed by <strong>FALCON SWIFT PVT. LTD.</strong></p>
        <p class="dev-website">Website: www.falconswift.online</p>
        <p class="dev-contact">Contact: 03208624173, 03263392082</p>
      </div>
    </div>
  </div>

  <div class="no-print">
    <button class="print-btn" onclick="window.print()">&#128424; Print Receipt</button>
  </div>

  <script>
    window.onload = function() {
      var img = document.querySelector('.logo-box img');
      if (img && !img.complete) {
        img.onload = function() { window.print(); };
        img.onerror = function() { window.print(); };
      } else {
        setTimeout(function() { window.print(); }, 120);
      }
    };
  </script>
</body>
</html>`;

    const w = window.open(
      "",
      "_blank",
      "width=440,height=720,toolbar=0,menubar=0,scrollbars=1",
    );
    if (w) {
      w.document.write(html);
      w.document.close();
      w.focus();
    }
  };

  const buildDefaultFeeRow = (ledger: Ledger, isNext: boolean): { same: SameMonthRow; next: NextMonthRow } => {
    const selectableHeads = feeHeads.filter((h) => (h.head_type || "").toLowerCase() !== "prev_balance");
    const tuitionMatch = selectableHeads.find((h) => {
      const hn = (h.head_name || "").trim().toLowerCase();
      return hn.includes("tuition") || hn.includes("monthly fee");
    }) || selectableHeads[0];
    const defaultHeadId = tuitionMatch ? String(tuitionMatch.head_id) : "custom";
    const defaultCustom = tuitionMatch ? "" : "Tuition Fee";
    const defaultAmt = ledger.monthly_fee
      ? String(ledger.monthly_fee)
      : (tuitionMatch && Number(tuitionMatch.default_amount) > 0 ? String(tuitionMatch.default_amount) : "");
    const pk = getPktYearMonth();
    const activePeriod = ledger.active_billing_period || { month: pk.month, year: pk.year };
    const nextPeriod = ledger.next_coming_period || {
      month: activePeriod.month === 12 ? 1 : activePeriod.month + 1,
      year: activePeriod.month === 12 ? activePeriod.year + 1 : activePeriod.year,
    };

    return {
      same: {
        head_id: defaultHeadId,
        custom_head_name: defaultCustom,
        billed_amount: defaultAmt,
        received_amount: defaultAmt,
        note: "",
      },
      next: {
        head_id: defaultHeadId,
        custom_head_name: defaultCustom,
        amount: isNext ? defaultAmt : "",
        target_month: nextPeriod.month,
        target_year: nextPeriod.year,
        note: "",
      },
    };
  };

  const openPayModal = async (ledger: Ledger, initialMode: "none" | "same_month" | "next_month" | "both" = "none") => {
    setSelectedLedger(ledger);
    const annRem = parseFloat((ledger.annual_remaining ?? 0) as any) || 0;
    const annLockedOnSlip = Boolean(ledger.annual_billed_slip_id);
    const pk = getPktYearMonth();
    const activeP = ledger.active_billing_period || { month: pk.month, year: pk.year };
    const defs = buildDefaultFeeRow(ledger, true);
    setPayForm({
      amount_paid: (parseFloat(ledger.remaining_amount as any) || 0).toString(),
      payment_method: "cash",
      received_by: user?.username || "",
      reference_no: "",
      notes: "",
      payment_date: getPktTodayStr(),
      discount_amount: "0",
      annual_amount_paid: (!annLockedOnSlip && annRem > 0) ? annRem.toString() : "0",
      annual_discount_amount: "0",
    });
    setMonthlyMode(initialMode);
    setSameTargetMonth(activeP.month);
    setSameTargetYear(activeP.year);
    setSameMonthRows([defs.same]);
    setNextMonthRows([defs.next]);
    setPayError("");
    setPaySuccess("");
    setLedgerPayments([]);
    setShowPayModal(true);

    setLoadingLedgerHistory(true);
    try {
      const res = await fetch(`${API}/fee-slips/admission-fees/${ledger.ledger_id}`);
      const d = await res.json();
      if (d.ledger) setSelectedLedger(d.ledger);
      setLedgerPayments(Array.isArray(d.payments) ? d.payments : []);
    } catch {
      setLedgerPayments([]);
    } finally {
      setLoadingLedgerHistory(false);
    }
  };

  const handleReverseAdmissionPayment = async (paymentId: number) => {
    if (!selectedLedger) return;
    if (!window.confirm("Reverse this admission fee payment record? Admission balances will update accordingly.")) return;
    try {
      const res = await fetch(`${API}/fee-slips/admission-fees/payments/${paymentId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reverse admission payment");
      notify.success("Admission payment reversed.");
      const refRes = await fetch(`${API}/fee-slips/admission-fees/${selectedLedger.ledger_id}`);
      const refData = await refRes.json();
      if (refData.ledger) setSelectedLedger(refData.ledger);
      setLedgerPayments(Array.isArray(refData.payments) ? refData.payments : []);
      fetchData();
    } catch (err: any) {
      notify.error(err.message || "Could not reverse payment");
    }
  };

  const handleCancelPendingAdjustment = async (adjustmentId: number, headName: string) => {
    if (!window.confirm(`Cancel scheduled next-month fee "${headName}"?`)) return;
    try {
      const res = await fetch(`${API}/fee-slips/pending-adjustments/${adjustmentId}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to cancel scheduled fee");
      notify.success(`Cancelled scheduled fee "${headName}".`);
      if (selectedLedger) {
        setSelectedLedger({
          ...selectedLedger,
          pending_adjustments: (selectedLedger.pending_adjustments || []).filter((a) => a.adjustment_id !== adjustmentId),
        });
      }
      fetchData();
    } catch (err: any) {
      notify.error(err.message || "Could not cancel scheduled fee");
    }
  };

  const resolveFeeHeadName = (headIdStr: string, customName: string): { head_id: number | null; head_name: string } => {
    if (headIdStr === "custom") {
      return { head_id: null, head_name: customName.trim() };
    }
    const idNum = parseInt(headIdStr, 10);
    const found = feeHeads.find((h) => h.head_id === idNum);
    return {
      head_id: isNaN(idNum) ? null : idNum,
      head_name: (found?.head_name || customName || "").trim(),
    };
  };

  const handlePay = async (
    e: React.FormEvent,
    shouldPrint: boolean = false,
  ) => {
    e.preventDefault();
    if (!selectedLedger) return;
    setPaying(true);
    setPayError("");
    setPaySuccess("");
    try {
      const includeSame = monthlyMode === "same_month" || monthlyMode === "both";
      const includeNext = monthlyMode === "next_month" || monthlyMode === "both";

      const same_month_items = includeSame
        ? sameMonthRows
            .map((r) => {
              const { head_id, head_name } = resolveFeeHeadName(r.head_id, r.custom_head_name);
              return {
                head_id,
                head_name: head_name || "Tuition Fee",
                billed_amount: parseFloat(r.billed_amount) || 0,
                received_amount: parseFloat(r.received_amount) || 0,
                note: r.note.trim() || null,
              };
            })
            .filter((x) => x.billed_amount > 0 || x.received_amount > 0)
        : [];

      const next_month_items = includeNext
        ? nextMonthRows
            .map((r) => {
              const { head_id, head_name } = resolveFeeHeadName(r.head_id, r.custom_head_name);
              return {
                head_id,
                head_name,
                amount: parseFloat(r.amount) || 0,
                target_month: r.target_month,
                target_year: r.target_year,
                note: r.note.trim() || null,
              };
            })
            .filter((x) => x.amount > 0 && x.head_name)
        : [];

      if (includeNext && next_month_items.length === 0) {
        throw new Error("Please select a Fee Head and enter a positive Amount for Next Coming Month.");
      }
      if (includeSame && same_month_items.length === 0) {
        throw new Error("Please enter a Fee Amount or Receiving Amount for Same Month.");
      }

      const payload = {
        ...payForm,
        same_month_items,
        same_target_month: includeSame ? sameTargetMonth : null,
        same_target_year: includeSame ? sameTargetYear : null,
        next_month_items,
      };
      const res = await fetch(
        `${API}/fee-slips/admission-fees/${selectedLedger.ledger_id}/pay`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);

      if (shouldPrint) {
        openReceiptWindow(
          selectedLedger,
          parseFloat(payForm.amount_paid) || 0,
          parseFloat(payForm.discount_amount) || 0,
          payForm.payment_date,
          parseFloat(selectedLedger.paid_amount as any) || 0,
          data.payment_id || selectedLedger.ledger_id,
          same_month_items.map((x) => ({ head_name: x.head_name, billed_amount: x.billed_amount, received_amount: x.received_amount })),
          next_month_items.map((x) => ({ head_name: x.head_name, amount: x.amount, target_month: x.target_month, target_year: x.target_year })),
          parseFloat(selectedLedger.discount_amount as any) || 0,
          parseFloat(payForm.annual_amount_paid) || 0,
          parseFloat(payForm.annual_discount_amount) || 0
        );
      }

      setPaySuccess(
        data.created_adjustments?.length
          ? `${data.message} · ${data.created_adjustments.length} fee(s) scheduled for next month.`
          : data.message
      );
      setTimeout(() => {
        setShowPayModal(false);
        fetchData();
      }, 1400);
    } catch (err: any) {
      setPayError(err.message);
    } finally {
      setPaying(false);
    }
  };

  const fmt = (n: number | string) =>
    new Intl.NumberFormat("en-PK", {
      style: "currency",
      currency: "PKR",
      minimumFractionDigits: 0,
    }).format(parseFloat(n?.toString() || "0"));

  const statusBadge = (s: string) => {
    if (s === "paid")
      return <span className="badge rounded-pill bg-success">Paid</span>;
    if (s === "partial")
      return (
        <span className="badge rounded-pill bg-warning text-dark">Partial</span>
      );
    return <span className="badge rounded-pill bg-danger">Unpaid</span>;
  };

  const filtered = ledgers.filter((l) => {
    if (!search || !search.trim()) return true;
    const q = search.trim().toLowerCase();

    const fullName = `${l.first_name || ""} ${l.last_name || ""}`.trim().toLowerCase();
    const nameWithFather = `${l.first_name || ""} ${l.father_name || ""}`.trim().toLowerCase();
    const admNo = (l.admission_no || "").toLowerCase();
    const fName = (l.first_name || "").toLowerCase();
    const lName = (l.last_name || "").toLowerCase();
    const father = (l.father_name || "").toLowerCase();
    const cls = (l.class_name || "").toLowerCase();
    const sec = (l.section_name || "").toLowerCase();
    const phone = (l.student_mobile || "").toLowerCase();
    const fPhone = (l.father_phone || "").toLowerCase();

    return (
      fName.includes(q) ||
      lName.includes(q) ||
      fullName.includes(q) ||
      nameWithFather.includes(q) ||
      admNo.includes(q) ||
      father.includes(q) ||
      cls.includes(q) ||
      sec.includes(q) ||
      phone.includes(q) ||
      fPhone.includes(q)
    );
  });

  return (
    <div className="container-fluid p-4 animate__animated animate__fadeIn">
      {/* Header */}
      <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center align-items-start gap-3 mb-4">
        <div>
          <h2 className="fw-bold mb-1 d-flex align-items-center flex-wrap gap-2" style={{ color: "var(--primary-dark)" }}>
            <i className="bi bi-credit-card-2-front me-1"></i>Admission Fee Ledger
            <span className="badge rounded-pill bg-light text-dark border ms-2" style={{ fontSize: "0.85rem", fontWeight: 500 }}>
              Academic Year: {activeYear?.year_name || "—"}
            </span>
          </h2>
          <p className="text-muted small mb-0">
            Track one-time admission fee outstanding per student auto-linked on admission.
          </p>
        </div>

      </div>

      {/* Stats Cards */}
      {stats && (
        <div className="row g-3 mb-4">
          {[
            {
              label: "Total Billed",
              value: fmt(stats.total_billed),
              color: "var(--primary-dark)",
              icon: "bi-file-earmark-text",
            },
            {
              label: "Collected",
              value: fmt(stats.total_collected),
              color: "#198754",
              icon: "bi-check-circle",
            },
            {
              label: "Outstanding",
              value: fmt(stats.total_outstanding),
              color: "#dc3545",
              icon: "bi-exclamation-circle",
            },
            {
              label: "Unpaid Students",
              value:
                parseInt(stats.unpaid_count) + parseInt(stats.partial_count),
              color: "var(--accent-orange)",
              icon: "bi-people",
            },
          ].map((s, i) => (
            <div className="col-md-3 col-6" key={i}>
              <div
                className="card border-0 shadow-sm h-100 animate__animated animate__fadeInUp"
                style={{
                  animationDelay: `${i * 0.08}s`,
                  borderLeft: `4px solid ${s.color}`,
                }}
              >
                <div className="card-body d-flex align-items-center gap-3">
                  <div
                    className="rounded-circle d-flex align-items-center justify-content-center"
                    style={{
                      width: 46,
                      height: 46,
                      minWidth: 46,
                      backgroundColor: `${s.color}18`,
                    }}
                  >
                    <i
                      className={`bi ${s.icon} fs-5`}
                      style={{ color: s.color }}
                    ></i>
                  </div>
                  <div className="min-w-0">
                    <div className="text-muted small fw-bold text-uppercase text-truncate">
                      {s.label}
                    </div>
                    <div
                      className="fw-bold"
                      style={{ color: s.color, fontSize: "1.1rem" }}
                    >
                      {s.value}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {stats && parseFloat(stats.annual_billed || "0") > 0 && (
        <div className="alert border-0 shadow-sm mb-4 d-flex flex-wrap align-items-center justify-content-between gap-2" style={{ background: "#f0fdf4", borderLeft: "4px solid #16a34a" }}>
          <div className="fw-bold text-success d-flex align-items-center gap-2">
            <i className="bi bi-calendar2-check-fill" />
            <span>Annual Fee / Fund (From New Admissions):</span>
          </div>
          <div className="d-flex flex-wrap gap-3 small fw-semibold">
            <span>Billed: <strong className="text-dark">{fmt(stats.annual_billed || 0)}</strong></span>
            <span>Collected: <strong className="text-success">{fmt(stats.annual_collected || 0)}</strong></span>
            <span>Outstanding: <strong className="text-danger">{fmt(stats.annual_outstanding || 0)}</strong></span>
            <span>Pending Students: <strong className="text-dark">{(parseInt(stats.annual_unpaid_count || "0", 10) + parseInt(stats.annual_partial_count || "0", 10))}</strong></span>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="card border-0 shadow-sm mb-4">
        <div className="card-body py-3 px-4">
          <div className="row g-3 align-items-center">
            {/* Search */}
            <div className="col-lg-4 col-md-6 col-12">
              <label className="form-label small fw-bold text-muted mb-1">
                <i className="bi bi-search me-1"></i>Search Student
              </label>
              <div className="input-group">
                <span className="input-group-text bg-light border-end-0">
                  <i className="bi bi-search text-muted"></i>
                </span>
                <input
                  type="text"
                  className="form-control border-start-0 border-end-0 bg-light"
                  placeholder="Name, father name, adm no, phone..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {search && (
                  <button
                    className="btn btn-light border border-start-0"
                    type="button"
                    onClick={() => setSearch("")}
                    title="Clear search"
                  >
                    <i className="bi bi-x-lg text-muted"></i>
                  </button>
                )}
              </div>
            </div>

            {/* Status Filter */}
            <div className="col-lg-3 col-md-3 col-6">
              <label className="form-label small fw-bold text-muted mb-1">
                <i className="bi bi-funnel me-1"></i>Payment Status
              </label>
              <select
                className="form-select bg-light"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
              >
                <option value="">Pending (Unpaid + Partial)</option>
                <option value="all">All Statuses (Show Paid too)</option>
                <option value="unpaid">Unpaid Only</option>
                <option value="partial">Partial Only</option>
                <option value="paid">Paid Only</option>
              </select>
            </div>

            {/* Class Filter */}
            <div className="col-lg-2 col-md-3 col-6">
              <label className="form-label small fw-bold text-muted mb-1">
                <i className="bi bi-mortarboard me-1"></i>Class
              </label>
              <select
                className="form-select bg-light"
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={c.class_id} value={c.class_id.toString()}>
                    {c.class_name}
                  </option>
                ))}
              </select>
            </div>

            {/* Academic Year Filter */}
            <div className="col-lg-3 col-md-6 col-12">
              <label className="form-label small fw-bold text-muted mb-1">
                <i className="bi bi-calendar-event me-1"></i>Academic Session
              </label>
              <select
                className="form-select bg-light"
                value={selectedAcademicYear}
                onChange={(e) => setSelectedAcademicYear(e.target.value)}
              >
                <option value="all">All Academic Sessions</option>
                {academicYears.map((y) => (
                  <option key={y.id} value={y.id.toString()}>
                    {y.year_name} {y.is_active ? "(Active Session)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active filter badges / Reset */}
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 pt-2 border-top mt-3">
            <div className="d-flex align-items-center gap-2 flex-wrap">
              <span className="badge rounded-pill bg-light text-dark border px-3 py-2">
                <strong>{filtered.length}</strong> of <strong>{ledgers.length}</strong> records matched
              </span>
              {selectedAcademicYear !== "all" && (
                <span className="badge rounded-pill bg-info bg-opacity-10 text-primary border border-info border-opacity-25 px-2 py-1 small">
                  Session: {academicYears.find(y => y.id.toString() === selectedAcademicYear)?.year_name || selectedAcademicYear}
                </span>
              )}
              {selectedClass !== "all" && (
                <span className="badge rounded-pill bg-secondary bg-opacity-10 text-dark border px-2 py-1 small">
                  Class: {classes.find(c => c.class_id.toString() === selectedClass)?.class_name || selectedClass}
                </span>
              )}
              {filterStatus && (
                <span className="badge rounded-pill bg-warning bg-opacity-10 text-dark border px-2 py-1 small">
                  Status: {filterStatus}
                </span>
              )}
              {search && (
                <span className="badge rounded-pill bg-primary bg-opacity-10 text-primary border px-2 py-1 small">
                  Search: &quot;{search}&quot;
                </span>
              )}
            </div>
            {(search || filterStatus !== "" || selectedClass !== "all" || selectedAcademicYear !== (activeYear ? activeYear.id.toString() : "all")) && (
              <button
                className="btn btn-sm btn-link text-danger text-decoration-none p-0 d-flex align-items-center gap-1"
                onClick={() => {
                  setSearch("");
                  setFilterStatus("");
                  setSelectedClass("all");
                  setSelectedAcademicYear(activeYear ? activeYear.id.toString() : "all");
                }}
              >
                <i className="bi bi-arrow-counterclockwise"></i> Reset Filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card border-0 shadow-sm animate__animated animate__fadeInUp">
        <div className="card-body p-0">
          {loading ? (
            <div className="text-center py-5">
              <div className="spinner-border text-primary"></div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="text-center py-5">
              <i className="bi bi-inbox fs-1 text-muted d-block mb-2"></i>
              <h5 className="fw-bold text-dark mb-1">No Admission Fee Records Found</h5>
              <p className="text-muted small mb-3">
                {search || filterStatus || selectedClass !== "all" || selectedAcademicYear !== "all"
                  ? "No students match your selected search or filter criteria."
                  : "No admission fee records have been created yet."}
              </p>
              <div className="d-flex justify-content-center gap-2">
                {(search || filterStatus || selectedClass !== "all" || selectedAcademicYear !== "all") && (
                  <button
                    className="btn btn-outline-secondary btn-sm"
                    onClick={() => {
                      setSearch("");
                      setFilterStatus("all");
                      setSelectedClass("all");
                      setSelectedAcademicYear("all");
                    }}
                  >
                    <i className="bi bi-arrow-counterclockwise me-1"></i> Show All Records
                  </button>
                )}

              </div>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table table-hover align-middle mb-0">
                <thead className="bg-light">
                  <tr>
                    <th className="ps-4 py-3 text-secondary">Student</th>
                    <th className="py-3 text-secondary">Class</th>
                    <th className="py-3 text-secondary">Monthly Fee</th>
                    <th className="py-3 text-secondary">Admission Fee</th>
                    <th className="py-3 text-secondary">Annual Fee</th>
                    <th className="py-3 text-secondary">Paid</th>
                    <th className="py-3 text-secondary">
                      <span className="text-danger fw-bold">Remaining</span>
                    </th>
                    <th className="py-3 text-secondary">Status</th>
                    <th className="pe-4 py-3 text-end text-secondary">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((ledger) => {
                    const hasAdmRem = (parseFloat(ledger.remaining_amount as any) || 0) > 0;
                    const annTotal = parseFloat((ledger.annual_total ?? 0) as any) || 0;
                    const annRem = parseFloat((ledger.annual_remaining ?? 0) as any) || 0;
                    const annPaidVal = parseFloat((ledger.annual_paid ?? 0) as any) || 0;
                    const hasAnnCollectibleHere = annRem > 0 && !ledger.annual_billed_slip_id;
                    const isAllCleared = ledger.status === "paid" && (!annTotal || ledger.annual_status === "paid");
                    const totalPaidAll = (parseFloat(ledger.paid_amount as any) || 0) + annPaidVal;
                    const totalRemAll = (parseFloat(ledger.remaining_amount as any) || 0) + annRem;
                    return (
                    <tr
                      key={ledger.ledger_id}
                      className={
                        !isAllCleared
                          ? "table-danger bg-opacity-10"
                          : ""
                      }
                    >
                      <td className="ps-4">
                        <div className="d-flex align-items-center gap-2">
                          <div
                            className="rounded-circle d-flex align-items-center justify-content-center fw-bold text-white"
                            style={{
                              width: 38,
                              height: 38,
                              minWidth: 38,
                              fontSize: "0.85rem",
                              backgroundColor: "var(--primary-teal)",
                            }}
                          >
                            {ledger.first_name[0]}
                            {ledger.last_name?.[0] || ""}
                          </div>
                          <div>
                            <div className="fw-bold text-dark d-flex align-items-center gap-2">
                              {ledger.first_name} {ledger.last_name}
                              {ledger.student_status && ledger.student_status !== "Active" && (
                                <span className="badge bg-danger bg-opacity-10 text-danger border border-danger border-opacity-25" style={{ fontSize: "0.65rem" }}>
                                  {ledger.student_status}
                                </span>
                              )}
                            </div>
                            <div className="text-muted small">
                              <span className="badge bg-light text-dark border me-1 font-monospace">{ledger.admission_no}</span>
                            </div>
                            <div className="text-muted small d-flex align-items-center gap-2 flex-wrap">
                              <span><i className="bi bi-person me-1"></i>{ledger.father_name || "—"}</span>
                              {(ledger.father_phone || ledger.student_mobile) && (
                                <span><i className="bi bi-telephone me-1 text-success"></i>{ledger.father_phone || ledger.student_mobile}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="text-muted small">
                        <span className="badge bg-light text-dark border">
                          {ledger.class_name}
                        </span>
                        {ledger.section_name && (
                          <span className="badge bg-light text-dark border ms-1">
                            {ledger.section_name}
                          </span>
                        )}
                      </td>
                      <td>
                        <span
                          className="fw-bold"
                          style={{ color: "var(--primary-teal)" }}
                        >
                          {fmt(ledger.monthly_fee)}
                        </span>
                        <div className="text-muted small">per month</div>
                      </td>
                      <td className="fw-bold text-dark">
                        {parseFloat(ledger.total_amount as any) > 0 ? fmt(ledger.total_amount) : <span className="text-muted fw-normal">—</span>}
                        {(ledger.pending_adjustments && ledger.pending_adjustments.length > 0) && (
                          <div className="mt-1">
                            <span className="badge bg-light text-primary border" style={{ fontSize: "0.65rem" }}>
                              <i className="bi bi-calendar-plus me-1" />{ledger.pending_adjustments.length} next-mo queued
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        {annTotal > 0 ? (
                          <div>
                            <div className="fw-bold text-dark">{fmt(annTotal)}</div>
                            {ledger.annual_billed_slip_id ? (
                              <span className="badge bg-info bg-opacity-15 text-primary border border-info" style={{ fontSize: "0.66rem" }}>
                                On Voucher #{ledger.annual_billed_slip_id}
                              </span>
                            ) : ledger.annual_status === "paid" ? (
                              <span className="badge bg-success bg-opacity-15 text-success" style={{ fontSize: "0.66rem" }}>Paid</span>
                            ) : (
                              <span className="badge bg-warning bg-opacity-25 text-dark" style={{ fontSize: "0.66rem" }}>
                                Rem: {fmt(annRem)}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted small">—</span>
                        )}
                      </td>
                      <td className="text-success fw-bold">
                        {fmt(totalPaidAll)}
                        {(parseFloat(ledger.discount_amount as any || "0") + parseFloat((ledger.annual_discount ?? 0) as any)) > 0 && (
                          <div className="text-info fw-semibold" style={{ fontSize: "0.72rem" }}>
                            Disc: {fmt(parseFloat(ledger.discount_amount as any || "0") + parseFloat((ledger.annual_discount ?? 0) as any))}
                          </div>
                        )}
                      </td>
                      <td>
                        {isAllCleared ? (
                          <span className="text-success fw-bold">—</span>
                        ) : (
                          <div>
                            <span className="fw-bold text-danger fs-6">
                              {fmt(totalRemAll)}
                            </span>
                            {hasAdmRem && annRem > 0 && (
                              <div className="text-muted" style={{ fontSize: "0.68rem" }}>
                                Adm {fmt(ledger.remaining_amount)} + Ann {fmt(annRem)}
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="d-flex flex-column align-items-center gap-1">
                          {parseFloat(ledger.total_amount as any) > 0
                            ? statusBadge(ledger.status)
                            : statusBadge(ledger.annual_status || ledger.status)}
                          {ledger.is_active_year === false && (
                            <span className="badge bg-secondary" style={{ fontSize: "0.62rem" }}>
                              <i className="bi bi-lock-fill me-1"></i>Closed
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="pe-4 text-end">
                        <button
                          className="btn btn-sm btn-light me-1"
                          onClick={() =>
                            router.push(
                              `/students/profile/${ledger.student_id}`,
                            )
                          }
                          title="View Profile"
                        >
                          <i className="bi bi-person text-secondary"></i>
                        </button>
                        {(hasAdmRem || hasAnnCollectibleHere) &&
                          hasPermission("fees", "write") &&
                          ledger.is_active_year !== false && (
                            <button
                              className="btn btn-sm btn-primary-custom"
                              onClick={() => openPayModal(ledger)}
                              title="Receive Payment"
                            >
                              <i className="bi bi-cash-coin me-1"></i>Receive
                            </button>
                          )}
                        {!hasAdmRem && annRem > 0 && ledger.annual_billed_slip_id && (
                          <span className="badge bg-light text-primary border px-2 py-1" style={{ fontSize: "0.72rem" }}>
                            In Monthly Voucher
                          </span>
                        )}
                        {(hasAdmRem || hasAnnCollectibleHere) && ledger.is_active_year === false && (
                          <span className="badge bg-secondary px-2 py-1" style={{ fontSize: "0.72rem" }}>
                            <i className="bi bi-lock-fill me-1"></i>Locked
                          </span>
                        )}
                        {isAllCleared && (
                          <div className="d-flex align-items-center gap-1 justify-content-end flex-wrap">
                            <span className="badge rounded-pill bg-success bg-opacity-10 text-success border border-success small px-2 py-1">
                              <i className="bi bi-check2 me-1"></i>Cleared
                            </span>
                            {hasPermission("fees", "write") && ledger.is_active_year !== false && (
                              <button
                                className="btn btn-sm fw-semibold"
                                style={{ fontSize: "0.72rem", backgroundColor: "#eef2ff", color: "#4338ca", border: "1px solid #c7d2fe", borderRadius: 6 }}
                                onClick={() => openPayModal(ledger, "same_month")}
                                title="Collect Same-Month Fee or Schedule Next Month"
                              >
                                <i className="bi bi-calendar2-plus me-1"></i>Month Fee
                              </button>
                            )}
                            <button
                              className="btn btn-sm btn-light border"
                              title="Print Receipt"
                              onClick={() =>
                                openReceiptWindow(
                                  ledger,
                                  parseFloat(ledger.paid_amount as any) || 0,
                                  parseFloat(ledger.discount_amount as any) || 0,
                                  ledger.last_payment_date || ledger.admission_date || getPktTodayStr(),
                                  0,
                                  ledger.last_payment_id || ledger.ledger_id,
                                  [],
                                  [],
                                  0,
                                  parseFloat((ledger.annual_paid ?? 0) as any) || 0,
                                  parseFloat((ledger.annual_discount ?? 0) as any) || 0
                                )
                              }
                            >
                              <i className="bi bi-printer text-secondary"></i>
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>



      {/* Payment Modal */}
      {showPayModal && selectedLedger && (
        <>
          <div className="modal-backdrop fade show"></div>
          <div className="modal fade show d-block" tabIndex={-1}>
            <div className={`modal-dialog modal-dialog-centered ${monthlyMode !== "none" ? "modal-lg" : ""}`}>
              <div className="modal-content border-0 shadow-lg">
                <div
                  className="modal-header text-white"
                  style={{ backgroundColor: "var(--primary-dark)" }}
                >
                  <h5 className="modal-title">
                    <i className="bi bi-cash-coin me-2"></i>Receive Admission
                    Fee Payment
                  </h5>
                  <button
                    className="btn-close btn-close-white"
                    onClick={() => setShowPayModal(false)}
                  ></button>
                </div>
                <div className="modal-body p-4">
                  {selectedLedger.is_active_year === false && (
                    <div className="alert alert-warning border-0 shadow-sm d-flex align-items-center gap-2 mb-3 py-2">
                      <i className="bi bi-lock-fill fs-5"></i>
                      <div className="small">
                        <strong>Fiscal Year Closed (Read-Only):</strong> This admission fee record belongs to a closed academic session ({selectedLedger.academic_year_name || "Closed"}). Payment collection is locked.
                      </div>
                    </div>
                  )}
                  {/* Student Summary */}
                  <div
                    className="rounded-3 p-3 mb-4"
                    style={{ backgroundColor: "var(--bg-main)" }}
                  >
                    <div className="fw-bold text-dark mb-1">
                      {selectedLedger.first_name} {selectedLedger.last_name}
                      <span className="text-muted small fw-normal ms-2">
                        {selectedLedger.admission_no}
                      </span>
                    </div>
                    <div className="text-muted small mb-3">
                      {selectedLedger.class_name} • Father:{" "}
                      {selectedLedger.father_name}
                    </div>
                    <div className="row g-2 text-center">
                      {[
                        {
                          label: "Total Admission Fee",
                          value: fmt(selectedLedger.total_amount),
                          color: "var(--primary-dark)",
                        },
                        {
                          label: "Already Paid",
                          value: fmt(selectedLedger.paid_amount),
                          color: "#198754",
                        },
                        {
                          label: "Remaining",
                          value: fmt(selectedLedger.remaining_amount),
                          color: "#dc3545",
                        },
                      ].map((s, i) => (
                        <div className="col-4" key={i}>
                          <div className="small text-muted">{s.label}</div>
                          <div className="fw-bold" style={{ color: s.color }}>
                            {s.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {payError && (
                    <div className="alert alert-danger py-2">{payError}</div>
                  )}
                  {paySuccess && (
                    <div className="alert alert-success py-2">
                      <i className="bi bi-check-circle me-2"></i>
                      {paySuccess}
                    </div>
                  )}

                  <form className="row g-3">
                    <div className="col-12">
                      <label className="form-label fw-bold small text-muted">
                        Amount Receiving <span className="text-danger">*</span>
                      </label>
                      <div className="input-group">
                        <span className="input-group-text bg-light fw-bold">
                          PKR
                        </span>
                        <input
                          type="number"
                          className="form-control fw-bold fs-5"
                          onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                          required
                          min="0"
                          max={
                            selectedLedger.remaining_amount -
                            (parseFloat(payForm.discount_amount) || 0)
                          }
                          value={payForm.amount_paid}
                          onChange={(e) =>
                            setPayForm((p) => ({
                              ...p,
                              amount_paid: e.target.value,
                            }))
                          }
                          placeholder="0"
                        />
                      </div>
                      <small className="text-muted">
                        Max:{" "}
                        {fmt(
                          selectedLedger.remaining_amount -
                            (parseFloat(payForm.discount_amount) || 0),
                        )}
                      </small>
                    </div>
                    <div className="col-12">
                      <label className="form-label fw-bold small text-muted">
                        Discount Amount (Admission Fee)
                      </label>
                      <div className="input-group">
                        <span className="input-group-text bg-light fw-bold">
                          PKR
                        </span>
                        <input
                          type="number"
                          className="form-control fw-bold fs-5"
                          onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                          min="0"
                          max={selectedLedger.remaining_amount}
                          value={payForm.discount_amount}
                          onChange={(e) => {
                            const disc = parseFloat(e.target.value) || 0;
                            const newPaid = Math.max(
                              0,
                              selectedLedger.remaining_amount - disc,
                            );
                            setPayForm((p) => ({
                              ...p,
                              discount_amount: e.target.value,
                              amount_paid: newPaid.toString(),
                            }));
                          }}
                          placeholder="0"
                        />
                      </div>
                      <small className="text-muted">
                        Will reduce the remaining Admission Fee balance directly.
                      </small>
                    </div>
                    {Number(selectedLedger.annual_total || 0) > 0 && (
                      <div className="col-12 mt-2 p-3 rounded border" style={{ background: "#f0fdf4", borderColor: "#bbf7d0" }}>
                        <div className="d-flex justify-content-between align-items-center mb-2">
                          <span className="fw-bold text-success">
                            <i className="bi bi-calendar2-check-fill me-1.5" />Annual Fee / Fund
                          </span>
                          <span className="small fw-semibold">
                            Total: {fmt(selectedLedger.annual_total || 0)} • Paid: {fmt(selectedLedger.annual_paid || 0)} • Rem: <strong className="text-danger">{fmt(selectedLedger.annual_remaining || 0)}</strong>
                          </span>
                        </div>
                        {selectedLedger.annual_billed_slip_id ? (
                          <div className="small text-primary fw-semibold">
                            <i className="bi bi-info-circle me-1" />
                            Pending Annual Fee has been transferred to Monthly Voucher #{selectedLedger.annual_billed_slip_id}. Please collect it from Collect Fee.
                          </div>
                        ) : Number(selectedLedger.annual_remaining || 0) <= 0 ? (
                          <div className="small text-success fw-semibold">
                            <i className="bi bi-check-circle-fill me-1" />Annual Fee already cleared.
                          </div>
                        ) : (
                          <div className="row g-2">
                            <div className="col-md-6">
                              <label className="form-label fw-bold small text-muted mb-1">Annual Fee Receiving</label>
                              <input
                                type="number"
                                className="form-control fw-bold text-success"
                                min="0"
                                max={Math.max(0, (selectedLedger.annual_remaining || 0) - (parseFloat(payForm.annual_discount_amount) || 0))}
                                onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                                value={payForm.annual_amount_paid}
                                onChange={(e) => setPayForm((p) => ({ ...p, annual_amount_paid: e.target.value }))}
                                placeholder="0"
                              />
                            </div>
                            <div className="col-md-6">
                              <label className="form-label fw-bold small text-muted mb-1">Annual Discount</label>
                              <input
                                type="number"
                                className="form-control"
                                min="0"
                                max={selectedLedger.annual_remaining || 0}
                                onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                                value={payForm.annual_discount_amount}
                                onChange={(e) => {
                                  const disc = parseFloat(e.target.value) || 0;
                                  const newAnnPaid = Math.max(0, (selectedLedger.annual_remaining || 0) - disc);
                                  setPayForm((p) => ({
                                    ...p,
                                    annual_discount_amount: e.target.value,
                                    annual_amount_paid: newAnnPaid.toString(),
                                  }));
                                }}
                                placeholder="0"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {/* ── Monthly / Fee Collection at Admission (Same Month vs Next Coming Month) ── */}
                    <div className="col-12 mt-3 p-3 rounded border" style={{ background: "#f8fafc", borderColor: "#cbd5e1" }}>
                      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                        <div>
                          <div className="fw-bold text-primary small">
                            <i className="bi bi-calendar2-check-fill me-1.5"></i>Monthly / Additional Fee Collection at Admission
                          </div>
                          <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                            Choose whether parent pays fee in the <strong>Same Month</strong> now or schedules for <strong>Next Coming Month</strong>
                          </div>
                        </div>
                        <div className="btn-group btn-group-sm" role="group">
                          {[
                            { id: "none", label: "Admission Only" },
                            { id: "same_month", label: "Same Month" },
                            { id: "next_month", label: "Next Month" },
                            { id: "both", label: "Both" },
                          ].map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              className={`btn ${monthlyMode === opt.id ? "btn-primary fw-bold" : "btn-outline-secondary bg-white text-dark"}`}
                              style={{ fontSize: "0.74rem" }}
                              onClick={() => setMonthlyMode(opt.id as any)}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Same Month Section */}
                      {(monthlyMode === "same_month" || monthlyMode === "both") && (() => {
                        const pkNow = getPktYearMonth();
                        const activeP = selectedLedger.active_billing_period || { month: pkNow.month, year: pkNow.year };
                        const activeYm = activeP.year * 12 + activeP.month;
                        const selectedSameYm = sameTargetYear * 12 + sameTargetMonth;
                        const isSameMonthClosed = Boolean(selectedLedger.has_generated_slips_in_class && selectedSameYm < activeYm);
                        const admP = selectedLedger.admission_period;
                        const existingSameSlip = (selectedLedger.monthly_slips || []).find(
                          (ms) => Number(ms.month) === Number(sameTargetMonth) && Number(ms.year) === Number(sameTargetYear)
                        );
                        return (
                          <div className="mt-2 p-2.5 rounded bg-white border border-info-subtle">
                            <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                              <div>
                                <span className="fw-bold small text-dark">
                                  <i className="bi bi-receipt me-1 text-info"></i>Active Month Collection ({MONTHS[(sameTargetMonth - 1) % 12]} {sameTargetYear})
                                </span>
                                {selectedLedger.has_generated_slips_in_class && (
                                  <span className="badge bg-info bg-opacity-10 text-primary border border-info-subtle ms-2" style={{ fontSize: "0.66rem" }}>
                                    Active Cycle: {MONTHS[(activeP.month - 1) % 12]} {activeP.year}
                                  </span>
                                )}
                              </div>
                              <div className="d-flex align-items-center gap-1.5">
                                <select
                                  className="form-select form-select-sm"
                                  style={{ width: 145, fontSize: "0.76rem" }}
                                  value={sameTargetMonth}
                                  onChange={(e) => setSameTargetMonth(parseInt(e.target.value, 10))}
                                >
                                  {MONTHS.map((mName, idx) => {
                                    const mNum = idx + 1;
                                    const mClosed = Boolean(selectedLedger.has_generated_slips_in_class && (sameTargetYear * 12 + mNum) < activeYm);
                                    return (
                                      <option key={mNum} value={mNum} disabled={mClosed}>
                                        {mName}{mClosed ? " (Closed)" : ""}
                                      </option>
                                    );
                                  })}
                                </select>
                                <input
                                  type="number"
                                  className="form-control form-control-sm"
                                  style={{ width: 78, fontSize: "0.76rem" }}
                                  value={sameTargetYear}
                                  onChange={(e) => setSameTargetYear(parseInt(e.target.value, 10) || getPktYearMonth().year)}
                                />
                              </div>
                            </div>

                            {isSameMonthClosed && (
                              <div className="alert alert-danger py-1.5 px-2.5 mb-2 border-0" style={{ fontSize: "0.72rem" }}>
                                <i className="bi bi-lock-fill me-1"></i>
                                <strong>{MONTHS[(sameTargetMonth - 1) % 12]} {sameTargetYear}</strong> is locked because <strong>{MONTHS[(activeP.month - 1) % 12]} {activeP.year}</strong> vouchers already exist. Switch to {MONTHS[(activeP.month - 1) % 12]} {activeP.year} to keep arrears intact.
                              </div>
                            )}

                            {selectedLedger.is_admission_month_closed && admP && (
                              <div className="alert alert-warning py-1.5 px-2.5 mb-2 d-flex justify-content-between align-items-center flex-wrap gap-2" style={{ fontSize: "0.72rem" }}>
                                <span>
                                  <i className="bi bi-calendar2-week me-1"></i>
                                  Student admitted in closed month <strong>{MONTHS[(admP.month - 1) % 12]} {admP.year}</strong>. Add its fee cleanly into <strong>{MONTHS[(activeP.month - 1) % 12]} {activeP.year}</strong> voucher without altering closed records:
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-warning fw-semibold py-0.5 px-2"
                                  style={{ fontSize: "0.7rem" }}
                                  onClick={() => {
                                    const shortMo = MONTHS[(admP.month - 1) % 12].slice(0, 3);
                                    const mFee = String(parseFloat((selectedLedger.monthly_fee ?? 0) as any) || 0);
                                    const newPreset: SameMonthRow = {
                                      head_id: "custom",
                                      custom_head_name: `Tuition Fee (${shortMo} Admission)`,
                                      billed_amount: mFee,
                                      received_amount: mFee,
                                      note: `${shortMo} ${admP.year} admission-month tuition included in active voucher`,
                                    };
                                    setSameMonthRows((prev) =>
                                      prev.some((r) => r.custom_head_name === newPreset.custom_head_name)
                                        ? prev
                                        : [...prev, newPreset]
                                    );
                                  }}
                                >
                                  <i className="bi bi-plus-circle me-1"></i>+ Add {MONTHS[(admP.month - 1) % 12].slice(0, 3)} Admission Fee
                                </button>
                              </div>
                            )}

                            {selectedLedger.wallet_summary && (selectedLedger.wallet_summary.advance_balance > 0 || selectedLedger.wallet_summary.opb_remaining > 0) && (
                              <div className="d-flex flex-wrap gap-2 mb-2" style={{ fontSize: "0.71rem" }}>
                                {selectedLedger.wallet_summary.advance_balance > 0 && (
                                  <span className="badge bg-success bg-opacity-10 text-success border border-success-subtle px-2 py-1">
                                    <i className="bi bi-wallet2 me-1"></i>Advance Wallet: {fmt(selectedLedger.wallet_summary.advance_balance)} (auto-applies on new slip)
                                  </span>
                                )}
                                {selectedLedger.wallet_summary.opb_remaining > 0 && !existingSameSlip && (
                                  <span className="badge bg-warning bg-opacity-10 text-dark border border-warning-subtle px-2 py-1">
                                    <i className="bi bi-exclamation-circle me-1"></i>Pending Opening Balance: {fmt(selectedLedger.wallet_summary.opb_remaining)} (carries onto new slip)
                                  </span>
                                )}
                              </div>
                            )}

                            {existingSameSlip ? (
                              <div className="alert py-1.5 px-2.5 mb-2 border-0" style={{ background: existingSameSlip.status === "paid" ? "#e0f2fe" : "#fef3c7", fontSize: "0.73rem" }}>
                                <i className="bi bi-info-circle-fill me-1"></i>
                                Monthly Slip <strong>#{existingSameSlip.slip_id}</strong> ({existingSameSlip.status.toUpperCase()}, Total: {fmt(existingSameSlip.total_amount)}, Paid: {fmt(existingSameSlip.paid_amount)}) already exists for {MONTHS[(sameTargetMonth - 1) % 12]} {sameTargetYear}.
                                {existingSameSlip.status === "paid"
                                  ? " Adding items here will reopen it cleanly as Partial (previous payment history stays intact)."
                                  : " Items & payments entered below will link right into this voucher."}
                              </div>
                            ) : (
                              <div className="alert alert-light py-1.5 px-2.5 mb-2 border text-muted d-flex justify-content-between align-items-center flex-wrap gap-2" style={{ fontSize: "0.72rem" }}>
                                <span>
                                  <i className="bi bi-link-45deg me-1 text-primary"></i>
                                  Will create &amp; link Monthly Voucher for {MONTHS[(sameTargetMonth - 1) % 12]} {sameTargetYear} (with OPB/advance sync).
                                </span>
                                {selectedLedger.class_plan_heads && selectedLedger.class_plan_heads.length > 0 && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-outline-primary py-0.5 px-2"
                                    style={{ fontSize: "0.7rem" }}
                                    onClick={() => {
                                      const mapped: SameMonthRow[] = (selectedLedger.class_plan_heads || []).map((ch) => ({
                                        head_id: String(ch.head_id),
                                        custom_head_name: "",
                                        billed_amount: String(ch.suggested_amount || 0),
                                        received_amount: String(ch.suggested_amount || 0),
                                        note: selectedLedger.class_plan_name ? `From ${selectedLedger.class_plan_name}` : "",
                                      }));
                                      if (mapped.length > 0) setSameMonthRows(mapped);
                                    }}
                                  >
                                    <i className="bi bi-list-check me-1"></i>Load Class Fee Plan Heads ({selectedLedger.class_plan_heads.length})
                                  </button>
                                )}
                              </div>
                            )}

                            <div className="d-flex flex-column gap-2">
                              {sameMonthRows.map((row, rIdx) => {
                                const resolvedRowHead = resolveFeeHeadName(row.head_id, row.custom_head_name).head_name.toLowerCase();
                                const dupAnnSameWarn = resolvedRowHead.includes("annual") && Boolean(selectedLedger.annual_billed_slip_id);
                                return (
                                <div key={rIdx} className="row g-2 align-items-end p-2 rounded border bg-light">
                                  <div className="col-md-4 col-12">
                                    <label className="form-label fw-bold text-muted mb-0" style={{ fontSize: "0.7rem" }}>Fee Head</label>
                                    <select
                                      className="form-select form-select-sm"
                                      value={row.head_id}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        const matched = feeHeads.find((h) => String(h.head_id) === val);
                                        const nextRows = [...sameMonthRows];
                                        nextRows[rIdx] = {
                                          ...row,
                                          head_id: val,
                                          billed_amount: matched && Number(matched.default_amount) > 0 ? String(matched.default_amount) : row.billed_amount,
                                          received_amount: matched && Number(matched.default_amount) > 0 ? String(matched.default_amount) : row.received_amount,
                                        };
                                        setSameMonthRows(nextRows);
                                      }}
                                    >
                                      {feeHeads.filter((h) => (h.head_type || "").toLowerCase() !== "prev_balance").map((h) => (
                                        <option key={h.head_id} value={String(h.head_id)}>{h.head_name}</option>
                                      ))}
                                      <option value="custom">+ Custom Fee Name...</option>
                                    </select>
                                    {row.head_id === "custom" && (
                                      <input
                                        type="text"
                                        className="form-control form-control-sm mt-1"
                                        placeholder="Enter head name (e.g. Tuition Fee, Books)"
                                        value={row.custom_head_name}
                                        onChange={(e) => {
                                          const nextRows = [...sameMonthRows];
                                          nextRows[rIdx] = { ...row, custom_head_name: e.target.value };
                                          setSameMonthRows(nextRows);
                                        }}
                                      />
                                    )}
                                  </div>
                                  <div className="col-md-3 col-6">
                                    <label className="form-label fw-bold text-muted mb-0" style={{ fontSize: "0.7rem" }}>Fee Amount (PKR)</label>
                                    <input
                                      type="number"
                                      min="0"
                                      className="form-control form-control-sm"
                                      onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                                      value={row.billed_amount}
                                      onChange={(e) => {
                                        const nextRows = [...sameMonthRows];
                                        nextRows[rIdx] = { ...row, billed_amount: e.target.value };
                                        setSameMonthRows(nextRows);
                                      }}
                                      placeholder="0"
                                    />
                                  </div>
                                  <div className="col-md-3 col-6">
                                    <label className="form-label fw-bold text-success mb-0" style={{ fontSize: "0.7rem" }}>Paying Now (PKR)</label>
                                    <input
                                      type="number"
                                      min="0"
                                      className="form-control form-control-sm fw-bold text-success"
                                      onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                                      value={row.received_amount}
                                      onChange={(e) => {
                                        const nextRows = [...sameMonthRows];
                                        nextRows[rIdx] = { ...row, received_amount: e.target.value };
                                        setSameMonthRows(nextRows);
                                      }}
                                      placeholder="0"
                                    />
                                  </div>
                                  <div className="col-md-2 col-12 d-flex gap-1 align-items-center justify-content-end">
                                    {sameMonthRows.length > 1 && (
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-outline-danger py-1 px-2"
                                        onClick={() => setSameMonthRows(sameMonthRows.filter((_, i) => i !== rIdx))}
                                      >
                                        <i className="bi bi-trash"></i>
                                      </button>
                                    )}
                                  </div>
                                  {dupAnnSameWarn && (parseFloat(row.billed_amount) || 0) > 0 && (
                                    <div className="col-12">
                                      <div className="alert alert-danger py-1 px-2 mb-0 small" style={{ fontSize: "0.7rem" }}>
                                        <i className="bi bi-exclamation-triangle-fill me-1"></i>
                                        Annual Fee is already billed onto Monthly Slip #{selectedLedger.annual_billed_slip_id}. Set Fee Amount = 0 to pay towards it instead of billing again.
                                      </div>
                                    </div>
                                  )}
                                  <div className="col-12">
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder="Note / remarks (optional)"
                                      style={{ fontSize: "0.72rem" }}
                                      value={row.note}
                                      onChange={(e) => {
                                        const nextRows = [...sameMonthRows];
                                        nextRows[rIdx] = { ...row, note: e.target.value };
                                        setSameMonthRows(nextRows);
                                      }}
                                    />
                                  </div>
                                </div>
                                );
                              })}
                              <div>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary py-0.5 px-2"
                                  style={{ fontSize: "0.72rem" }}
                                  onClick={() => setSameMonthRows([...sameMonthRows, buildDefaultFeeRow(selectedLedger, false).same])}
                                >
                                  <i className="bi bi-plus-circle me-1"></i>Add Another Fee Head
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Next Coming Month Section */}
                      {(monthlyMode === "next_month" || monthlyMode === "both") && (() => {
                        const pkNow = getPktYearMonth();
                        const activeP = selectedLedger.active_billing_period || { month: pkNow.month, year: pkNow.year };
                        const activeYm = activeP.year * 12 + activeP.month;
                        const admMoShort = selectedLedger.admission_period
                          ? MONTHS[(selectedLedger.admission_period.month - 1) % 12].slice(0, 3)
                          : MONTHS[(activeP.month - 1) % 12].slice(0, 3);
                        return (
                        <div className="mt-2 p-2.5 rounded bg-white border border-primary-subtle">
                          <div className="d-flex justify-content-between align-items-center mb-2">
                            <span className="fw-bold small text-primary">
                              <i className="bi bi-calendar-plus me-1"></i>Schedule for Next Coming Month Voucher
                            </span>
                            {selectedLedger.next_coming_period && (
                              <span className="badge bg-primary bg-opacity-10 text-primary border border-primary-subtle" style={{ fontSize: "0.66rem" }}>
                                Next Ungenerated: {MONTHS[(selectedLedger.next_coming_period.month - 1) % 12]} {selectedLedger.next_coming_period.year}
                              </span>
                            )}
                          </div>
                          <div className="d-flex flex-column gap-2">
                            {nextMonthRows.map((row, rIdx) => {
                              const resolvedNextHead = resolveFeeHeadName(row.head_id, row.custom_head_name).head_name.toLowerCase();
                              const conflictSlip = (selectedLedger.monthly_slips || []).find(
                                (ms) => Number(ms.month) === Number(row.target_month) && Number(ms.year) === Number(row.target_year)
                              );
                              const targetPastClosed = Boolean(selectedLedger.has_generated_slips_in_class && (row.target_year * 12 + row.target_month) < activeYm);
                              const dupAnnNextWarn = resolvedNextHead.includes("annual") && (
                                Boolean(selectedLedger.annual_billed_slip_id) || Number(selectedLedger.annual_remaining || 0) > 0
                              );
                              const isTuitionNext = resolvedNextHead.includes("tuition");
                              return (
                                <div key={rIdx} className="row g-2 align-items-end p-2 rounded border bg-light">
                                  <div className="col-md-4 col-12">
                                    <label className="form-label fw-bold text-muted mb-0" style={{ fontSize: "0.7rem" }}>Fee Head</label>
                                    <select
                                      className="form-select form-select-sm"
                                      value={row.head_id}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        const matched = feeHeads.find((h) => String(h.head_id) === val);
                                        const nextList = [...nextMonthRows];
                                        nextList[rIdx] = {
                                          ...row,
                                          head_id: val,
                                          amount: matched && Number(matched.default_amount) > 0 ? String(matched.default_amount) : row.amount,
                                        };
                                        setNextMonthRows(nextList);
                                      }}
                                    >
                                      {feeHeads.filter((h) => (h.head_type || "").toLowerCase() !== "prev_balance").map((h) => (
                                        <option key={h.head_id} value={String(h.head_id)}>{h.head_name}</option>
                                      ))}
                                      <option value="custom">+ Custom Fee Name...</option>
                                    </select>
                                    {row.head_id === "custom" && (
                                      <input
                                        type="text"
                                        className="form-control form-control-sm mt-1"
                                        placeholder="Enter head name"
                                        value={row.custom_head_name}
                                        onChange={(e) => {
                                          const nextList = [...nextMonthRows];
                                          nextList[rIdx] = { ...row, custom_head_name: e.target.value };
                                          setNextMonthRows(nextList);
                                        }}
                                      />
                                    )}
                                    {isTuitionNext && !resolvedNextHead.includes("deferred") && (
                                      <button
                                        type="button"
                                        className="btn btn-link btn-sm p-0 text-decoration-none mt-1"
                                        style={{ fontSize: "0.68rem" }}
                                        onClick={() => {
                                          const nextList = [...nextMonthRows];
                                          nextList[rIdx] = {
                                            ...row,
                                            head_id: "custom",
                                            custom_head_name: `Tuition Fee (${admMoShort} Deferred)`,
                                            note: row.note || `${admMoShort} deferred fee`,
                                          };
                                          setNextMonthRows(nextList);
                                        }}
                                      >
                                        <i className="bi bi-tag me-1"></i>Label as &quot;Tuition Fee ({admMoShort} Deferred)&quot;
                                      </button>
                                    )}
                                  </div>
                                  <div className="col-md-3 col-5">
                                    <label className="form-label fw-bold text-muted mb-0" style={{ fontSize: "0.7rem" }}>Target Month</label>
                                    <select
                                      className="form-select form-select-sm"
                                      value={row.target_month}
                                      onChange={(e) => {
                                        const nextList = [...nextMonthRows];
                                        nextList[rIdx] = { ...row, target_month: parseInt(e.target.value, 10) };
                                        setNextMonthRows(nextList);
                                      }}
                                    >
                                      {MONTHS.map((mName, idx) => {
                                        const mNum = idx + 1;
                                        const mPast = Boolean(selectedLedger.has_generated_slips_in_class && (row.target_year * 12 + mNum) < activeYm);
                                        return (
                                          <option key={mNum} value={mNum} disabled={mPast}>
                                            {mName}{mPast ? " (Closed)" : ""}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  </div>
                                  <div className="col-md-2 col-3">
                                    <label className="form-label fw-bold text-muted mb-0" style={{ fontSize: "0.7rem" }}>Year</label>
                                    <input
                                      type="number"
                                      className="form-control form-control-sm"
                                      value={row.target_year}
                                      onChange={(e) => {
                                        const nextList = [...nextMonthRows];
                                        nextList[rIdx] = { ...row, target_year: parseInt(e.target.value, 10) || getPktYearMonth().year };
                                        setNextMonthRows(nextList);
                                      }}
                                    />
                                  </div>
                                  <div className="col-md-2 col-4">
                                    <label className="form-label fw-bold text-primary mb-0" style={{ fontSize: "0.7rem" }}>Amount (PKR)</label>
                                    <input
                                      type="number"
                                      min="1"
                                      className="form-control form-control-sm fw-bold text-primary"
                                      onKeyDown={(e) => ["e", "E", "+", "-"].includes(e.key) && e.preventDefault()}
                                      value={row.amount}
                                      onChange={(e) => {
                                        const nextList = [...nextMonthRows];
                                        nextList[rIdx] = { ...row, amount: e.target.value };
                                        setNextMonthRows(nextList);
                                      }}
                                      placeholder="0"
                                    />
                                  </div>
                                  <div className="col-md-1 col-12 d-flex justify-content-end">
                                    {nextMonthRows.length > 1 && (
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-outline-danger py-1 px-2"
                                        onClick={() => setNextMonthRows(nextMonthRows.filter((_, i) => i !== rIdx))}
                                      >
                                        <i className="bi bi-trash"></i>
                                      </button>
                                    )}
                                  </div>
                                  {(conflictSlip || targetPastClosed) && (
                                    <div className="col-12">
                                      <div className="alert alert-danger py-1 px-2 mb-0 small" style={{ fontSize: "0.7rem" }}>
                                        <i className="bi bi-exclamation-triangle-fill me-1"></i>
                                        {conflictSlip
                                          ? `Slip #${conflictSlip.slip_id} already exists for ${MONTHS[(row.target_month - 1) % 12]} ${row.target_year} — switch to Active/Same Month or pick an ungenerated month.`
                                          : `${MONTHS[(row.target_month - 1) % 12]} ${row.target_year} is closed/past relative to active period (${MONTHS[(activeP.month - 1) % 12]} ${activeP.year}).`}
                                      </div>
                                    </div>
                                  )}
                                  {dupAnnNextWarn && (
                                    <div className="col-12">
                                      <div className="alert alert-danger py-1 px-2 mb-0 small" style={{ fontSize: "0.7rem" }}>
                                        <i className="bi bi-exclamation-triangle-fill me-1"></i>
                                        {selectedLedger.annual_billed_slip_id
                                          ? `Annual Fee was already billed on Slip #${selectedLedger.annual_billed_slip_id}.`
                                          : `Student already has unbilled Annual Fee (${fmt(selectedLedger.annual_remaining || 0)}) on Admission Ledger, which auto-adds on next voucher generation — scheduling again would duplicate Annual Fee!`}
                                      </div>
                                    </div>
                                  )}
                                  <div className="col-12">
                                    <input
                                      type="text"
                                      className="form-control form-control-sm"
                                      placeholder="Note / remarks (optional)"
                                      style={{ fontSize: "0.72rem" }}
                                      value={row.note}
                                      onChange={(e) => {
                                        const nextList = [...nextMonthRows];
                                        nextList[rIdx] = { ...row, note: e.target.value };
                                        setNextMonthRows(nextList);
                                      }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                            <div>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-primary py-0.5 px-2"
                                style={{ fontSize: "0.72rem" }}
                                onClick={() => setNextMonthRows([...nextMonthRows, buildDefaultFeeRow(selectedLedger, true).next])}
                              >
                                <i className="bi bi-plus-circle me-1"></i>Add Another Next-Month Item
                              </button>
                            </div>
                          </div>
                        </div>
                        );
                      })()}

                      {/* Already Scheduled Next-Month Items List (from pending_family_adjustments) */}
                      {(selectedLedger.pending_adjustments && selectedLedger.pending_adjustments.length > 0) && (
                        <div className="mt-2.5 pt-2 border-top">
                          <div className="small fw-bold text-primary mb-1.5">
                            <i className="bi bi-clock-history me-1"></i>Already Queued for Next Coming Month ({selectedLedger.pending_adjustments.length})
                          </div>
                          <div className="d-flex flex-column gap-1">
                            {selectedLedger.pending_adjustments.map((adj) => (
                              <div key={adj.adjustment_id} className="d-flex justify-content-between align-items-center bg-white rounded px-2.5 py-1.5 border" style={{ fontSize: "0.74rem" }}>
                                <div>
                                  <span className="fw-bold text-dark">{adj.head_name}</span>
                                  {adj.target_month && adj.target_year && (
                                    <span className="badge bg-light text-primary border ms-2" style={{ fontSize: "0.66rem" }}>
                                      {MONTHS[(adj.target_month - 1) % 12]} {adj.target_year}
                                    </span>
                                  )}
                                  {adj.reason && <span className="text-muted ms-2">· {adj.reason}</span>}
                                </div>
                                <div className="d-flex align-items-center gap-2">
                                  <span className="fw-bold text-primary">{fmt(adj.amount)}</span>
                                  {hasPermission("fees", "write") && selectedLedger.is_active_year !== false && (
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-outline-danger py-0 px-1.5"
                                      title="Cancel scheduled fee"
                                      onClick={() => handleCancelPendingAdjustment(adj.adjustment_id, adj.head_name)}
                                    >
                                      <i className="bi bi-x-lg"></i>
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Recent Admission Payment History */}
                    {(loadingLedgerHistory || ledgerPayments.length > 0) && (
                      <div className="col-12 mt-2 p-2.5 rounded border bg-light">
                        <div className="small fw-bold text-dark mb-1.5">
                          <i className="bi bi-clock-history me-1 text-success" />Admission Payment History
                        </div>
                        {loadingLedgerHistory ? (
                          <div className="text-center py-2"><div className="spinner-border spinner-border-sm text-secondary" /></div>
                        ) : (
                          <div className="d-flex flex-column gap-1">
                            {ledgerPayments.map((p) => {
                              const sumPay = (parseFloat(p.amount_paid as any) || 0) + (parseFloat(p.annual_amount_paid as any) || 0);
                              return (
                                <div key={p.payment_id} className="d-flex justify-content-between align-items-center bg-white rounded px-2.5 py-1.5 border" style={{ fontSize: "0.75rem" }}>
                                  <div>
                                    <strong className="text-success">{fmt(sumPay)}</strong>
                                    <span className="text-muted ms-2">via {p.payment_method}</span>
                                    {p.received_by && <span className="text-muted ms-2">· {p.received_by}</span>}
                                  </div>
                                  <div className="d-flex align-items-center gap-2">
                                    <span className="text-muted">{String(p.payment_date || "").slice(0, 10)}</span>
                                    {hasPermission("fees", "write") && selectedLedger.is_active_year !== false && (
                                      <button
                                        type="button"
                                        className="btn btn-sm btn-outline-danger py-0 px-1.5"
                                        title="Reverse this admission payment"
                                        onClick={() => handleReverseAdmissionPayment(p.payment_id)}
                                      >
                                        <i className="bi bi-arrow-counterclockwise"></i>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="col-6">
                      <label className="form-label fw-bold small text-muted">
                        Payment Method
                      </label>
                      <select
                        className="form-select"
                        value={payForm.payment_method}
                        onChange={(e) =>
                          setPayForm((p) => ({
                            ...p,
                            payment_method: e.target.value,
                          }))
                        }
                      >
                        <option value="cash">Cash</option>
                        <option value="bank">Bank Transfer</option>
                        <option value="online">Online</option>
                        <option value="cheque">Cheque</option>
                      </select>
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-bold small text-muted">
                        Payment Date
                      </label>
                      <input
                        type="date"
                        className="form-control"
                        value={payForm.payment_date}
                        onChange={(e) =>
                          setPayForm((p) => ({
                            ...p,
                            payment_date: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-bold small text-muted">
                        Received By
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        value={payForm.received_by}
                        onChange={(e) =>
                          setPayForm((p) => ({
                            ...p,
                            received_by: e.target.value,
                          }))
                        }
                        placeholder="Staff name"
                      />
                    </div>
                    <div className="col-6">
                      <label className="form-label fw-bold small text-muted">
                        Reference / Receipt No
                      </label>
                      <input
                        type="text"
                        className="form-control"
                        value={payForm.reference_no}
                        onChange={(e) =>
                          setPayForm((p) => ({
                            ...p,
                            reference_no: e.target.value,
                          }))
                        }
                        placeholder="Optional"
                      />
                    </div>
                    <div className="col-12">
                      <label className="form-label fw-bold small text-muted">
                        Notes
                      </label>
                      <textarea
                        className="form-control"
                        rows={2}
                        value={payForm.notes}
                        onChange={(e) =>
                          setPayForm((p) => ({ ...p, notes: e.target.value }))
                        }
                        placeholder="Optional note..."
                      ></textarea>
                    </div>
                    <div className="col-12 d-flex gap-2 justify-content-end mt-2">
                      <button
                        type="button"
                        className="btn btn-secondary-custom px-4"
                        onClick={() => setShowPayModal(false)}
                      >
                        Cancel
                      </button>
                      {hasPermission("fees", "write") && selectedLedger.is_active_year !== false && (
                        <div className="btn-group">
                          <button
                            type="submit"
                            className="btn btn-primary-custom px-4"
                            onClick={(e) => handlePay(e, false)}
                            disabled={paying}
                          >
                            {paying ? (
                              <>
                                <span className="spinner-border spinner-border-sm me-2"></span>
                                ...
                              </>
                            ) : (
                              <>
                                <i className="bi bi-check2 me-2"></i>Confirm
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary px-3"
                            style={{
                              borderLeft: "1px solid rgba(255,255,255,0.2)",
                            }}
                            onClick={(e) => handlePay(e, true)}
                            disabled={paying}
                          >
                            <i className="bi bi-printer me-1"></i> Print
                          </button>
                        </div>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
