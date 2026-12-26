import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { AppShell, PageHeader } from "@/components/AppShell";
import { useSession } from "@/hooks/useSession";
import { allows } from "@/lib/rbac";
import { NoAccess, StatusPill } from "@/components/records";
import { formatDate, formatMoney } from "@/lib/records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/finance/operations/")({
  head: () => ({
    meta: [
      { title: "Finance Operations — Kalexi Brokerage" },
      { name: "description", content: "Manage outgoing payments, payroll, tax obligations, service pricing and balance-sheet registers." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FinanceOperationsPage,
});

const today = new Date().toISOString().slice(0, 10);
const currentMonthStart = today.slice(0,7) + "-01";
const nextMonthPayDate = (() => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() + 1, 5).toISOString().slice(0, 10);
})();
const METHODS = ["bank_transfer", "mobile_money", "cash", "cheque", "card", "other"] as const;
const CATEGORIES = [
  ["goods", "Goods and supplies"],
  ["fine", "Fines and penalties"],
  ["rent", "Rent"],
  ["utilities", "Utilities"],
  ["professional_services", "Professional services"],
  ["travel", "Travel and transport"],
  ["other", "Other operating payment"],
  ["liability_settlement", "Settle an existing liability"],
] as const;

function FinanceOperationsPage() {
  const { data: session } = useSession();
  const qc = useQueryClient();
  const access = session?.access;
  const canView = allows(access, "finance.view");
  const canPaymentsView = allows(access, "finance.payments.view");
  const canManagePayments = allows(access, "finance.payments.manage");
  const canConfigure = allows(access, "finance.configure");
  const canManageBalanceSheet = canConfigure && allows(access, "finance.create");
  const canPayrollView = allows(access, "finance.payroll.view");
  const canPayrollManage = allows(access, "finance.payroll.manage");
  const canPayrollApprove = allows(access, "finance.payroll.approve");
  const canTaxView = allows(access, "finance.tax.view");
  const canTaxManage = allows(access, "finance.tax.manage");
  const [tab, setTab] = useState("payments");
  const [editingService, setEditingService] = useState<{
    id: string; code: string; name: string; category: string; description: string;
    price: string; currency: string; billingUnit: string; terms: string;
    paymentMethods: string[]; allowCustomPrice: boolean;
  } | null>(null);

  const [payment, setPayment] = useState({
    category: "goods", payee: "", description: "", amount: "", currency: "UGX",
    method: "bank_transfer", reference: "", paidOn: today, expenseAccountId: "", fundingAccountId: "", liabilityId: "",
  });
  const [service, setService] = useState({
    code: "", name: "", description: "", category: "brokerage", price: "",
    currency: "UGX", billingUnit: "per_service", terms: "",
    paymentMethods: ["bank_transfer","mobile_money","cash"], allowCustomPrice: false,
  });
  const [asset, setAsset] = useState({
    name: "", type: "equipment", description: "", acquiredOn: today, cost: "",
    currency: "UGX", assetAccountId: "", fundingAccountId: "", location: "", serial: "",
  });
  const [liability, setLiability] = useState({
    creditor: "", type: "supplier", description: "", openedOn: today, dueOn: "",
    amount: "", currency: "UGX", liabilityAccountId: "", counterAccountId: "",
  });
  const [payrollEmployee, setPayrollEmployee] = useState({
    profileId: "", employeeRef: "", gross: "", currency: "UGX", residency: "resident",
    multipleEmployers: false, nssfEligible: true, otherDeductions: "0", start: today,
  });
  const [payrollPeriod, setPayrollPeriod] = useState(today.slice(0, 7) + "-01");
  const [payDate, setPayDate] = useState(nextMonthPayDate);
  const [taxForm, setTaxForm] = useState({
    type: "VAT", periodStart: today.slice(0, 7) + "-01", periodEnd: today,
    dueOn: today, currency: "UGX", amount: "",
    notes: "", liabilityAccountId: "", counterAccountId: "",
  });
  const [taxPayment, setTaxPayment] = useState({ id: "", amount: "", paidOn: today, reference: "" });
  const [received, setReceived] = useState({ cashAccountId: "", sourceAccountId: "", amount: "", date: today, description: "" });

  const financeSettings = useQuery({
    queryKey: ["finance-settings"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_settings").select("base_currency").eq("singleton", true).single();
      if (error) throw error;
      return data;
    },
  });
  const accounts = useQuery({
    queryKey: ["finance-operations-accounts"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_accounts")
        .select("id,account_code,name,account_type,is_active,is_cash_account")
        .eq("is_active", true).order("account_code");
      if (error) throw error;
      return data ?? [];
    },
  });
  const balances = useQuery({
    queryKey: ["finance-account-balances"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_account_balances");
      if (error) throw error;
      return data ?? [];
    },
  });
  const cashBalances = useQuery({
    queryKey: ["finance-cash-available-balances"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_cash_available_balances");
      if (error) throw error;
      return data ?? [];
    },
  });
  const metrics = useQuery({
    queryKey: ["finance-management-metrics", "month-to-date"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("finance_management_metrics", { _from: null, _to: null });
      if (error) throw error;
      return data as {
        currency: string; revenue: number; expenses: number; net_profit: number;
        profit_margin_pct: number | null; cash_balance_ledger: number; cash_inflows: number;
        cash_outflows: number; net_cash_flow: number; cash_runway_months_ledger: number | null;
        monthly: { month:string; revenue:number; expenses:number; net_profit:number; cash_inflows:number; cash_outflows:number; net_cash_flow:number }[];
        cash_basis_warning: string; profit_basis_warning: string;
      };
    },
  });
  const postedJournals = useQuery({
    queryKey: ["finance-posted-month-journals", currentMonthStart, today],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_journal_entries")
        .select("id").eq("status","posted").gte("entry_date",currentMonthStart).lte("entry_date",today).limit(2000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const postedJournalLines = useQuery({
    queryKey: ["finance-posted-month-lines", (postedJournals.data ?? []).map((j) => j.id)],
    enabled: canView && (postedJournals.data ?? []).length>0,
    queryFn: async () => {
      const ids = (postedJournals.data ?? []).map((j) => j.id);
      const { data, error } = await supabase.from("finance_journal_lines")
        .select("journal_id,account_id,base_debit,base_credit").in("journal_id",ids).limit(10000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const services = useQuery({
    queryKey: ["finance-service-catalog"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_service_catalog")
        .select("id,service_code,name,description,category,default_price,currency,billing_unit,payment_methods,payment_terms,allow_custom_price,is_active")
        .order("category").order("name");
      if (error) throw error;
      return data ?? [];
    },
  });
  const serviceQuotes = useQuery({
    queryKey: ["finance-service-quotes"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_service_quotes")
        .select("id,client_id,service_code_snapshot,service_name_snapshot,amount,currency,payment_method,payment_terms_snapshot,status,created_at")
        .order("created_at", { ascending: false }).limit(500);
      if (error) throw error;
      return data ?? [];
    },
  });
  const quotedClients = useQuery({
    queryKey: ["finance-service-quote-clients", (serviceQuotes.data ?? []).map((q) => q.client_id)],
    enabled: canView && (serviceQuotes.data ?? []).length>0,
    queryFn: async () => {
      const ids = [...new Set((serviceQuotes.data ?? []).map((q) => q.client_id))];
      const { data, error } = await supabase.from("clients").select("id,client_ref,full_name").in("id",ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const disbursements = useQuery({
    queryKey: ["finance-disbursements"],
    enabled: canPaymentsView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_disbursements")
        .select("id,payment_ref,category,payee_name,description,amount,currency,payment_method,payment_reference,paid_on,status,journal_entry_id,liability_id")
        .order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const assets = useQuery({
    queryKey: ["finance-asset-register"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_asset_register")
        .select("id,asset_ref,asset_name,asset_type,acquired_on,cost,currency,status,location,journal_entry_id")
        .order("acquired_on", { ascending: false }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const liabilities = useQuery({
    queryKey: ["finance-liability-register"],
    enabled: canView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_liability_register")
        .select("id,liability_ref,creditor_name,liability_type,opened_on,due_on,original_amount,amount_paid,currency,status,journal_entry_id")
        .order("opened_on", { ascending: false }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const payrollSettings = useQuery({
    queryKey: ["payroll-employee-settings"],
    enabled: canPayrollView || canPayrollManage,
    queryFn: async () => {
      const { data, error } = await supabase.from("payroll_employee_settings")
        .select("id,profile_id,employee_ref,gross_monthly_salary,currency,tax_residency,nssf_eligible,active,employment_start,employment_end")
        .order("employee_ref");
      if (error) throw error;
      return data ?? [];
    },
  });
  const staffProfiles = useQuery({
    queryKey: ["payroll-eligible-staff"],
    enabled: canPayrollView || canPayrollManage,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_payroll_eligible_profiles");
      if (error) throw error;
      return data ?? [];
    },
  });
  const payrollRuns = useQuery({
    queryKey: ["payroll-runs"],
    enabled: canPayrollView || canPayrollManage,
    queryFn: async () => {
      const { data, error } = await supabase.from("payroll_runs")
        .select("id,run_ref,period_start,period_end,pay_date,currency,status,employee_count,gross_total,paye_total,employee_nssf_total,employer_nssf_total,net_total,journal_entry_id")
        .order("period_start", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
  const taxObligations = useQuery({
    queryKey: ["tax-obligations"],
    enabled: canTaxView || canTaxManage,
    queryFn: async () => {
      const { data, error } = await supabase.from("tax_obligations")
        .select("id,obligation_ref,obligation_type,period_start,period_end,due_on,currency,amount,amount_paid,status,notes")
        .order("due_on", { ascending: true }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const payrollJournals = useQuery({
    queryKey: ["payroll-journal-statuses", (payrollRuns.data ?? []).map((r) => r.journal_entry_id).filter(Boolean)],
    enabled: (canPayrollView || canPayrollManage) && (payrollRuns.data ?? []).some((r) => Boolean(r.journal_entry_id)),
    queryFn: async () => {
      const ids = [...new Set((payrollRuns.data ?? []).map((r) => r.journal_entry_id).filter((id): id is string => Boolean(id)))];
      const { data, error } = await supabase.from("finance_journal_entries").select("id,status").in("id", ids);
      if (error) throw error;
      return data ?? [];
    },
  });
  const taxPayments = useQuery({
    queryKey: ["tax-obligation-payments"],
    enabled: canTaxView || canTaxManage,
    queryFn: async () => {
      const { data, error } = await supabase.from("tax_obligation_payments")
        .select("id,obligation_id,amount,paid_on,payment_reference,status,journal_entry_id,created_at")
        .order("created_at", { ascending: false }).limit(300);
      if (error) throw error;
      return data ?? [];
    },
  });
  const batchItems = useQuery({
    queryKey: ["finance-payment-batch-items"],
    enabled: canPaymentsView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_payment_batch_items")
        .select("id,batch_id,payroll_item_id,payee_name,payee_reference,amount,currency,status,provider_reference,failure_reason")
        .order("created_at", { ascending: true }).limit(1000);
      if (error) throw error;
      return data ?? [];
    },
  });
  const paymentBatches = useQuery({
    queryKey: ["finance-payment-batches"],
    enabled: canPaymentsView,
    queryFn: async () => {
      const { data, error } = await supabase.from("finance_payment_batches")
        .select("id,batch_ref,batch_type,currency,total_amount,item_count,status,source_payroll_run_id,created_at")
        .order("created_at", { ascending: false }).limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });

  const invalidateFinance = () => {
    for (const key of [
      ["finance-disbursements"], ["finance-service-quotes"], ["finance-journals"], ["finance-approval-journals"],
      ["finance-account-balances"], ["finance-management-metrics", "month-to-date"],
      ["finance-asset-register"], ["finance-liability-register"], ["payroll-runs"],
      ["payroll-employee-settings"], ["tax-obligations"], ["finance-payment-batches"], ["finance-payment-batch-items"], ["tax-obligation-payments"], ["payroll-journal-statuses"], ["finance-posted-month-journals"], ["finance-posted-month-lines"],
    ]) void qc.invalidateQueries({ queryKey: key });
  };

  const recordMoneyReceived = useMutation({
    mutationFn: async () => {
      const baseCurrency = financeSettings.data?.base_currency;
      if (!baseCurrency) throw new Error("Finance base currency is unavailable.");
      const amount = Number(received.amount);
      if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) throw new Error("Enter a valid amount.");
      if (received.description.trim().length < 3) throw new Error("Describe where the money came from.");
      const cashAccount = (accounts.data ?? []).find((a) => a.id === received.cashAccountId && a.is_active && a.is_cash_account && a.account_type === "asset");
      const sourceAccount = (accounts.data ?? []).find((a) => a.id === received.sourceAccountId && a.is_active && ["income","equity","liability"].includes(a.account_type));
      if (!cashAccount) throw new Error("Choose an active company cash or bank account.");
      if (!sourceAccount) throw new Error("Choose the source: revenue, owner capital or loan.");
      const { error } = await supabase.rpc("create_finance_journal", {
        _entry_date: received.date,
        _description: received.description.trim(),
        _lines: [
          { account_id: cashAccount.id, currency: baseCurrency, debit: amount, credit: 0, exchange_rate: 1 },
          { account_id: sourceAccount.id, currency: baseCurrency, debit: 0, credit: amount, exchange_rate: 1 },
        ],
        _source_key: `cash-receipt:${crypto.randomUUID()}`,
        _source_type: "manual",
        _source_id: null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Money received recorded and sent for approval. Account balances update after posting.");
      setReceived({ cashAccountId: "", sourceAccountId: "", amount: "", date: today, description: "" });
      invalidateFinance();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const setCashAccount = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      if (!canConfigure || !canManageBalanceSheet) throw new Error("Only authorised Finance administrators can configure company cash accounts.");
      const account = (accounts.data ?? []).find((a) => a.id === id && a.account_type === "asset");
      if (!account) throw new Error("Only asset accounts can be used as cash or bank accounts.");
      const { error } = await supabase.from("finance_accounts").update({ is_cash_account: enabled }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Company account configuration updated.");
      void qc.invalidateQueries({ queryKey: ["finance-operations-accounts"] });
      void qc.invalidateQueries({ queryKey: ["finance-cash-available-balances"] });
      void qc.invalidateQueries({ queryKey: ["finance-account-balances"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const createPayment = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("create_finance_disbursement", {
        _category: payment.category,
        _payee_name: payment.payee.trim(),
        _description: payment.description.trim(),
        _amount: Number(payment.amount),
        _currency: payment.currency,
        _payment_method: payment.method,
        _payment_reference: payment.reference.trim(),
        _paid_on: payment.paidOn,
        _expense_account_id: payment.category === "liability_settlement" ? null : payment.expenseAccountId,
        _liability_id: payment.category === "liability_settlement" ? payment.liabilityId : null,
        _funding_account_id: payment.fundingAccountId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Payment submitted for independent journal approval. No bank transfer was sent by Kalexi.");
      setPayment({ category:"goods",payee:"",description:"",amount:"",currency:"UGX",method:"bank_transfer",reference:"",paidOn:today,expenseAccountId:"",fundingAccountId:"",liabilityId:"" });
      invalidateFinance();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const createService = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session expired. Sign in again.");
      const { error } = await supabase.from("finance_service_catalog").insert({
        service_code: service.code.trim().toUpperCase(),
        name: service.name.trim(),
        description: service.description.trim() || null,
        category: service.category.trim(),
        default_price: Number(service.price),
        currency: service.currency,
        billing_unit: service.billingUnit,
        payment_terms: service.terms.trim() || null,
        payment_methods: service.paymentMethods,
        allow_custom_price: service.allowCustomPrice,
        created_by: session.userId,
        updated_by: session.userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Service and price added to the catalogue.");
      setService({ code:"",name:"",description:"",category:"brokerage",price:"",currency:"UGX",billingUnit:"per_service",terms:"",paymentMethods:["bank_transfer","mobile_money","cash"],allowCustomPrice:false });
      void qc.invalidateQueries({ queryKey: ["finance-service-catalog"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const toggleService = useMutation({
    mutationFn: async (item: {id:string;is_active:boolean}) => {
      if (!session) throw new Error("Your session expired. Sign in again.");
      const { error } = await supabase.from("finance_service_catalog")
        .update({ is_active: !item.is_active, updated_by: session.userId, updated_at: new Date().toISOString() }).eq("id",item.id);
      if (error) throw error;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["finance-service-catalog"] }),
    onError: (error: Error) => toast.error(error.message),
  });

  const updateServiceDetails = useMutation({
    mutationFn: async () => {
      if (!session || !editingService) throw new Error("Your session expired. Sign in again.");
      if (!editingService.code.trim() || !editingService.name.trim()) {
        throw new Error("Service code and service name are required.");
      }
      if (!Number.isFinite(Number(editingService.price)) || Number(editingService.price) < 0) {
        throw new Error("Enter a valid non-negative service price.");
      }
      if (editingService.paymentMethods.length === 0) {
        throw new Error("Select at least one accepted payment method.");
      }
      const { error } = await supabase.from("finance_service_catalog").update({
        service_code: editingService.code.trim().toUpperCase(),
        name: editingService.name.trim(),
        category: editingService.category.trim() || "general",
        description: editingService.description.trim() || null,
        default_price: Number(editingService.price),
        currency: editingService.currency,
        billing_unit: editingService.billingUnit,
        payment_terms: editingService.terms.trim() || null,
        payment_methods: editingService.paymentMethods,
        allow_custom_price: editingService.allowCustomPrice,
        updated_by: session.userId,
        updated_at: new Date().toISOString(),
      }).eq("id", editingService.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Service details and pricing updated. Existing client quotations remain unchanged.");
      setEditingService(null);
      void qc.invalidateQueries({ queryKey: ["finance-service-catalog"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const createAsset = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("create_finance_asset_record", {
        _asset_name: asset.name.trim(), _asset_type: asset.type, _description: asset.description,
        _acquired_on: asset.acquiredOn, _cost: Number(asset.cost), _currency: asset.currency,
        _asset_account_id: asset.assetAccountId, _funding_account_id: asset.fundingAccountId,
        _location: asset.location || null, _serial_number: asset.serial || null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Asset registered. Its acquisition journal is awaiting independent approval.");
      setAsset({ name:"",type:"equipment",description:"",acquiredOn:today,cost:"",currency:"UGX",assetAccountId:"",fundingAccountId:"",location:"",serial:"" });
      invalidateFinance();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const createLiability = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("create_finance_liability_record", {
        _creditor_name: liability.creditor.trim(), _liability_type: liability.type,
        _description: liability.description, _opened_on: liability.openedOn,
        _due_on: liability.dueOn || null, _amount: Number(liability.amount),
        _currency: liability.currency, _liability_account_id: liability.liabilityAccountId,
        _counter_account_id: liability.counterAccountId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Liability recorded. Its journal is awaiting independent approval.");
      setLiability({ creditor:"",type:"supplier",description:"",openedOn:today,dueOn:"",amount:"",currency:"UGX",liabilityAccountId:"",counterAccountId:"" });
      invalidateFinance();
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const addPayrollEmployee = useMutation({
    mutationFn: async () => {
      if (!session) throw new Error("Your session expired. Sign in again.");
      const { error } = await supabase.from("payroll_employee_settings").insert({
        profile_id: payrollEmployee.profileId, employee_ref: payrollEmployee.employeeRef.trim(),
        gross_monthly_salary: Number(payrollEmployee.gross), currency: payrollEmployee.currency,
        tax_residency: payrollEmployee.residency, multiple_employers: payrollEmployee.multipleEmployers,
        nssf_eligible: payrollEmployee.nssfEligible, other_monthly_deductions: Number(payrollEmployee.otherDeductions),
        employment_start: payrollEmployee.start, active: true, created_by: session.userId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Employee added to payroll setup.");
      setPayrollEmployee({ profileId:"",employeeRef:"",gross:"",currency:"UGX",residency:"resident",multipleEmployers:false,nssfEligible:true,otherDeductions:"0",start:today });
      void qc.invalidateQueries({ queryKey: ["payroll-employee-settings"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const updatePayrollEmployee = useMutation({
    mutationFn: async (input: {id:string;gross:number;active:boolean}) => {
      if (!session) throw new Error("Your session expired. Sign in again.");
      const { error } = await supabase.from("payroll_employee_settings")
        .update({ gross_monthly_salary: input.gross, active: input.active, updated_by: session.userId, updated_at: new Date().toISOString() })
        .eq("id",input.id);
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Payroll employee settings updated. Existing payroll runs remain unchanged."); void qc.invalidateQueries({ queryKey: ["payroll-employee-settings"] }); },
    onError: (error: Error) => toast.error(error.message),
  });
  const generatePayroll = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("create_payroll_run", { _period_start: payrollPeriod, _pay_date: payDate });
      if (error) throw error;
      return data;
    },
    onSuccess: () => { toast.success("Payroll calculated and saved as a draft."); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const payrollAction = useMutation({
    mutationFn: async (input: {id:string;action:"submit"|"approve"|"reject"|"batch"}) => {
      if (input.action === "submit") {
        const { error } = await supabase.rpc("submit_payroll_run", { _run_id: input.id });
        if (error) throw error;
      } else if (input.action === "approve" || input.action === "reject") {
        const note = input.action === "reject" ? window.prompt("Reason for rejecting this payroll run?") : null;
        if (input.action === "reject" && !note) throw new Error("A rejection reason is required.");
        const { error } = await supabase.rpc("review_payroll_run", { _run_id: input.id, _decision: input.action === "approve" ? "approved" : "rejected", _note: note });
        if (error) throw error;
      } else {
        const { error } = await supabase.rpc("create_payroll_payment_batch", { _run_id: input.id });
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Payroll workflow updated."); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const createTax = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("record_tax_obligation", {
        _obligation_type: taxForm.type, _period_start: taxForm.periodStart, _period_end: taxForm.periodEnd,
        _due_on: taxForm.dueOn, _currency: taxForm.currency, _amount: Number(taxForm.amount), _notes: taxForm.notes || null,
        _liability_account_id: taxForm.liabilityAccountId, _counter_account_id: taxForm.counterAccountId,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Tax obligation submitted for independent journal approval."); setTaxForm({type:"VAT",periodStart:today.slice(0,7)+"-01",periodEnd:today,dueOn:today,currency:"UGX",amount:"",notes:"",liabilityAccountId:"",counterAccountId:""}); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const payTax = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("record_tax_obligation_payment", {
        _obligation_id: taxPayment.id, _amount: Number(taxPayment.amount),
        _paid_on: taxPayment.paidOn, _payment_reference: taxPayment.reference.trim(),
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Tax payment recorded and journal submitted for approval."); setTaxPayment({id:"",amount:"",paidOn:today,reference:""}); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const exportPayrollBatch = useMutation({
    mutationFn: async (batch: {id:string;batch_ref:string}) => {
      const { data, error } = await supabase.from("finance_payment_batch_items")
        .select("payee_name,payee_reference,amount,currency")
        .eq("batch_id", batch.id).order("payee_name");
      if (error) throw error;
      if (!data?.length) throw new Error("This payment batch has no payment items to export.");
      const quote = (value: string | number | null) => `"${String(value ?? "").replaceAll('"','""')}"`;
      const csv = [["Batch reference","Payee","Payee reference","Amount","Currency"],
        ...data.map((item) => [batch.batch_ref,item.payee_name,item.payee_reference,Number(item.amount).toFixed(2),item.currency])]
        .map((row) => row.map(quote).join(",")).join("\\r\\n");
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = `${batch.batch_ref}.csv`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      const { error: markError } = await supabase.rpc("mark_finance_payment_batch_exported", { _batch_id: batch.id });
      if (markError) throw markError;
    },
    onSuccess: () => { toast.success("Payment register CSV downloaded and batch marked as exported. This does not send money or confirm settlement."); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const recordBatchItemResult = useMutation({
    mutationFn: async (input: {itemId:string;result:"paid"|"failed";reference?:string;reason?:string}) => {
      const { error } = await supabase.rpc("record_finance_payment_batch_item_result", {
        _item_id: input.itemId, _result: input.result,
        _provider_reference: input.reference ?? null, _failure_reason: input.reason ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => { toast.success("Payment result recorded. Successful payments remain processing until their settlement journal is independently approved."); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });
  const batchAction = useMutation({
    mutationFn: async (input: {id:string;action:"submit"|"approve"|"reject"}) => {
      if (input.action === "submit") {
        const { error } = await supabase.rpc("submit_finance_payment_batch", { _batch_id: input.id });
        if (error) throw error;
      } else {
        const note = input.action === "reject" ? window.prompt("Reason for rejecting this payment batch?") : null;
        if (input.action === "reject" && !note) throw new Error("A rejection reason is required.");
        const { error } = await supabase.rpc("review_finance_payment_batch", { _batch_id: input.id, _decision: input.action === "approve" ? "approved" : "rejected", _note: note });
        if (error) throw error;
      }
    },
    onSuccess: () => { toast.success("Payment batch workflow updated."); invalidateFinance(); },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!canView) return <AppShell><PageHeader title="Finance operations" /><NoAccess module="Finance" /></AppShell>;

  const expenseAccounts = (accounts.data ?? []).filter((a) => a.account_type === "expense");
  const assetAccounts = (accounts.data ?? []).filter((a) => a.account_type === "asset");
  const fundingAccounts = (accounts.data ?? []).filter((a) => ["asset","liability","equity"].includes(a.account_type));
  const liabilityAccounts = (accounts.data ?? []).filter((a) => a.account_type === "liability");
  const liabilityCounterAccounts = (accounts.data ?? []).filter((a) => ["asset","expense"].includes(a.account_type));
  const totals = (balances.data ?? []).reduce((sum, row) => {
    if (row.account_type === "asset") sum.assets += Number(row.balance);
    if (row.account_type === "liability") sum.liabilities += Number(row.balance);
    if (row.account_type === "equity") sum.equity += Number(row.balance);
    return sum;
  }, { assets:0,liabilities:0,equity:0 });
  const pendingLiabilitySettlements = new Map<string,number>();
  for (const payment of disbursements.data ?? []) {
    if (payment.liability_id && payment.status==="pending_approval") {
      pendingLiabilitySettlements.set(payment.liability_id,(pendingLiabilitySettlements.get(payment.liability_id) ?? 0)+Number(payment.amount));
    }
  }
  const liabilityAvailable = (item: {id:string;original_amount:number;amount_paid:number}) =>
    Math.max(0,Number(item.original_amount)-Number(item.amount_paid)-(pendingLiabilitySettlements.get(item.id) ?? 0));
  const pendingTaxPayments = new Map<string,number>();
  for (const payment of taxPayments.data ?? []) {
    if (payment.status==="pending_approval") pendingTaxPayments.set(payment.obligation_id,(pendingTaxPayments.get(payment.obligation_id) ?? 0)+Number(payment.amount));
  }
  const outstandingLiabilities = (liabilities.data ?? []).filter((l) => ["active","partially_paid"].includes(l.status))
    .reduce((sum,l) => sum + liabilityAvailable(l),0);

  const accountById = new Map((accounts.data ?? []).map((account) => [account.id,account]));
  const driverMap = new Map<string,{name:string;type:string;amount:number}>();
  for (const line of postedJournalLines.data ?? []) {
    const account = accountById.get(line.account_id);
    if (!account || !["income","expense"].includes(account.account_type)) continue;
    const amount = account.account_type==="income"
      ? Number(line.base_credit)-Number(line.base_debit)
      : Number(line.base_debit)-Number(line.base_credit);
    if (amount<=0) continue;
    const current = driverMap.get(account.id) ?? {name:account.name,type:account.account_type,amount:0};
    current.amount += amount;
    driverMap.set(account.id,current);
  }
  const revenueDrivers = [...driverMap.values()].filter((d)=>d.type==="income").sort((a,b)=>b.amount-a.amount);
  const expenseDrivers = [...driverMap.values()].filter((d)=>d.type==="expense").sort((a,b)=>b.amount-a.amount);

  return (
    <AppShell>
      <PageHeader
        title="Finance operations"
        description="Controlled payments, payroll, tax obligations, service pricing and balance-sheet registers."
        actions={<div className="flex flex-wrap gap-2"><Button onClick={() => setTab("accounts")}>Company accounts</Button><Button onClick={() => setTab("services")}>Set up services & prices</Button><Button variant="outline" asChild><Link to="/finance">Finance overview</Link></Button><Button variant="outline" asChild><Link to="/finance/approvals">Approval queue</Link></Button></div>}
      />
      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Ledger assets" value={formatMoney(totals.assets, "UGX")} />
        <Metric label="Ledger liabilities" value={formatMoney(totals.liabilities, "UGX")} />
        <Metric label="Registered liabilities outstanding" value={formatMoney(outstandingLiabilities, "UGX")} />
        <Metric label="Active service prices" value={String((services.data ?? []).filter((s) => s.is_active).length)} />
      </div>
      <Tabs value={tab} onValueChange={setTab} className="space-y-4">
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="accounts">Company accounts</TabsTrigger>
          <TabsTrigger value="payments">Outgoing payments</TabsTrigger>
          <TabsTrigger value="payroll">Payroll</TabsTrigger>
          <TabsTrigger value="tax">Taxes</TabsTrigger>
          <TabsTrigger value="services">Service pricing</TabsTrigger>
          <TabsTrigger value="assets">Assets & liabilities</TabsTrigger>
          <TabsTrigger value="performance">Performance</TabsTrigger>
        </TabsList>

        <TabsContent value="accounts" className="space-y-4">
          <Card><CardContent className="grid gap-4 p-5 md:grid-cols-2">
            <div className="md:col-span-2"><h2 className="font-semibold">Record money received</h2><p className="text-xs text-muted-foreground">Choose the company account that received the money and identify whether it is service income, owner capital or a loan. The entry goes through the normal approval process.</p></div>
            <Field label="Money received into"><Select value={received.cashAccountId} onValueChange={(v) => setReceived((p) => ({...p,cashAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose bank, mobile money or cash account" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => a.is_active && a.is_cash_account && a.account_type === "asset").map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Source of money"><Select value={received.sourceAccountId} onValueChange={(v) => setReceived((p) => ({...p,sourceAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose income, capital or loan" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => a.is_active && ["income","equity","liability"].includes(a.account_type)).map((a) => <SelectItem key={a.id} value={a.id}>{a.name} · {a.account_type}</SelectItem>)}</SelectContent></Select></Field>
            <Field label={`Amount (${financeSettings.data?.base_currency ?? "UGX"})`}><Input type="number" min="0.01" step="0.01" value={received.amount} onChange={(e) => setReceived((p) => ({...p,amount:e.target.value}))} /></Field>
            <Field label="Date received"><Input type="date" value={received.date} onChange={(e) => setReceived((p) => ({...p,date:e.target.value}))} /></Field>
            <div className="md:col-span-2"><Field label="Reference / explanation"><Input value={received.description} onChange={(e) => setReceived((p) => ({...p,description:e.target.value}))} /></Field></div>
            <div className="md:col-span-2"><Button disabled={recordMoneyReceived.isPending || !received.cashAccountId || !received.sourceAccountId || !received.amount || !received.description.trim()} onClick={() => recordMoneyReceived.mutate()}>{recordMoneyReceived.isPending ? "Saving…" : "Record money received"}</Button></div>
          </CardContent></Card>
          <Card><CardContent className="p-5"><h2 className="mb-2 font-semibold">Company money accounts</h2><p className="mb-4 text-xs text-muted-foreground">These are the real places company funds are held. Only active asset accounts marked as cash or bank accounts appear in payment allocation lists. Configure account types with Finance administrator access.</p>
            {(accounts.data ?? []).filter((a) => a.account_type === "asset").length === 0 ? <Notice text="No asset accounts have been configured." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Account</th><th className="p-2">Purpose</th><th className="p-2 text-right">Available balance</th>{canManageBalanceSheet ? <th className="p-2">Use for money</th> : null}</tr></thead><tbody>{(accounts.data ?? []).filter((a) => a.account_type === "asset").map((a) => { const b = (cashBalances.data ?? []).find((x) => x.account_id === a.id); const ledgerBalance = (balances.data ?? []).find((x) => x.account_id === a.id); return <tr key={a.id} className="border-b"><td className="p-2"><p className="font-medium">{a.name}</p><p className="text-xs text-muted-foreground">{a.account_code}</p></td><td className="p-2">{a.is_cash_account ? "Cash / bank account" : "Other company asset"}</td><td className="p-2 text-right tabular-nums">{a.is_cash_account ? formatMoney(Number(b?.available_balance ?? 0), b?.base_currency ?? financeSettings.data?.base_currency ?? "UGX") : formatMoney(Number(ledgerBalance?.balance ?? 0), ledgerBalance?.base_currency ?? financeSettings.data?.base_currency ?? "UGX")}</td>{canManageBalanceSheet ? <td className="p-2"><Button size="sm" variant={a.is_cash_account ? "outline" : "default"} disabled={setCashAccount.isPending || !a.is_active} onClick={() => setCashAccount.mutate({id:a.id,enabled:!a.is_cash_account})}>{a.is_cash_account ? "Remove cash role" : "Set as money account"}</Button></td> : null}</tr>; })}</tbody></table></div>}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="payments" className="space-y-4">
          {canManagePayments ? (
            <Card><CardContent className="grid gap-4 p-5 md:grid-cols-2">
              <div className="md:col-span-2"><h2 className="font-semibold">Record outgoing payment</h2><p className="text-xs text-muted-foreground">Record a payment already made outside Kalexi. Submission creates a balanced journal awaiting independent approval. This does not send money.</p></div>
              <Field label="Payment category"><Select value={payment.category} onValueChange={(v) => setPayment((p) => ({...p,category:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CATEGORIES.map(([v,l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Payee / supplier"><Input value={payment.payee} onChange={(e) => setPayment((p) => ({...p,payee:e.target.value}))} /></Field>
              <Field label="Description"><Input value={payment.description} onChange={(e) => setPayment((p) => ({...p,description:e.target.value}))} /></Field>
              <Field label="Amount"><Input type="number" min="0.01" step="0.01" value={payment.amount} onChange={(e) => setPayment((p) => ({...p,amount:e.target.value}))} /></Field>
              <Field label="Payment method"><Select value={payment.method} onValueChange={(v) => setPayment((p) => ({...p,method:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{labelMethod(m)}</SelectItem>)}</SelectContent></Select></Field>
              <Field label="Payment reference"><Input value={payment.reference} onChange={(e) => setPayment((p) => ({...p,reference:e.target.value}))} /></Field>
              <Field label="Payment date"><Input type="date" value={payment.paidOn} onChange={(e) => setPayment((p) => ({...p,paidOn:e.target.value}))} /></Field>
              <Field label="Pay from cash / bank account"><Select value={payment.fundingAccountId} onValueChange={(v) => setPayment((p) => ({...p,fundingAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose where the money will come from" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => a.is_cash_account && a.account_type === "asset").map((a) => { const b = (cashBalances.data ?? []).find((x) => x.account_id === a.id); const available = Number(b?.available_balance ?? 0); return <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name} · {formatMoney(available,b?.base_currency ?? payment.currency)} available after pending payments</SelectItem>; })}</SelectContent></Select></Field>
              {payment.category === "liability_settlement" ? (
                <Field label="Liability to settle"><Select value={payment.liabilityId} onValueChange={(v) => setPayment((p) => ({...p,liabilityId:v}))}><SelectTrigger><SelectValue placeholder="Choose liability" /></SelectTrigger><SelectContent>{(liabilities.data ?? []).filter((l) => ["active","partially_paid"].includes(l.status)).map((l) => <SelectItem key={l.id} value={l.id}>{l.liability_ref} · {l.creditor_name} · {formatMoney(liabilityAvailable(l),l.currency)} available after pending payments</SelectItem>)}</SelectContent></Select></Field>
              ) : (
                <Field label="Expense account"><Select value={payment.expenseAccountId} onValueChange={(v) => setPayment((p) => ({...p,expenseAccountId:v}))}><SelectTrigger><SelectValue placeholder="Choose expense account" /></SelectTrigger><SelectContent>{expenseAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field>
              )}
              <div className="md:col-span-2"><Button disabled={createPayment.isPending || !payment.payee.trim() || !payment.description.trim() || !payment.amount || !payment.reference.trim() || !payment.fundingAccountId || (payment.category === "liability_settlement" ? !payment.liabilityId : !payment.expenseAccountId)} onClick={() => createPayment.mutate()}>{createPayment.isPending ? "Submitting…" : "Submit payment for approval"}</Button></div>
            </CardContent></Card>
          ) : <Notice text="Your role can view payments but cannot create them." />}
          <Card><CardContent className="p-5">
            <h2 className="mb-3 font-semibold">Payment register</h2>
            {!canPaymentsView ? <Notice text="Payment register access is restricted to authorized Finance and Management roles." /> : (disbursements.data ?? []).length === 0 ? <Notice text="No outgoing payments have been recorded." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Reference</th><th className="p-2">Payee</th><th className="p-2">Category</th><th className="p-2">Amount</th><th className="p-2">Method</th><th className="p-2">Date</th><th className="p-2">Status</th></tr></thead><tbody>{(disbursements.data ?? []).map((d) => <tr key={d.id} className="border-b"><td className="p-2 font-mono text-xs">{d.payment_ref}</td><td className="p-2">{d.payee_name}</td><td className="p-2">{labelCategory(d.category)}</td><td className="p-2">{formatMoney(Number(d.amount),d.currency)}</td><td className="p-2">{labelMethod(d.payment_method)}</td><td className="p-2">{formatDate(d.paid_on)}</td><td className="p-2"><StatusPill status={d.status} /></td></tr>)}</tbody></table></div>}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="payroll" className="space-y-4">
          {canPayrollManage ? <Card><CardContent className="grid gap-3 p-5 md:grid-cols-2">
            <div className="md:col-span-2"><h2 className="font-semibold">Add employee to payroll</h2><p className="text-xs text-muted-foreground">Payroll is for employee profiles, not agent directory records. Confirm residency and NSSF eligibility before setup.</p></div>
            <Field label="Employee"><Select value={payrollEmployee.profileId} onValueChange={(v) => setPayrollEmployee((p) => ({...p,profileId:v}))}><SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger><SelectContent>{(staffProfiles.data ?? []) .filter((p) => !(payrollSettings.data ?? []).some((s) => s.profile_id===p.profile_id)).map((p) => <SelectItem key={p.profile_id} value={p.profile_id}>{p.full_name}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Employee reference"><Input value={payrollEmployee.employeeRef} onChange={(e) => setPayrollEmployee((p) => ({...p,employeeRef:e.target.value}))} /></Field>
            <Field label="Gross monthly salary (UGX)"><Input type="number" min="0" step="0.01" value={payrollEmployee.gross} onChange={(e) => setPayrollEmployee((p) => ({...p,gross:e.target.value}))} /></Field>
            <Field label="Tax residency"><Select value={payrollEmployee.residency} onValueChange={(v) => setPayrollEmployee((p) => ({...p,residency:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="resident">Ugandan resident</SelectItem><SelectItem value="non_resident">Non-resident</SelectItem></SelectContent></Select></Field>
            <Field label="Other monthly deductions"><Input type="number" min="0" step="0.01" value={payrollEmployee.otherDeductions} onChange={(e) => setPayrollEmployee((p) => ({...p,otherDeductions:e.target.value}))} /></Field>
            <Field label="Employment start"><Input type="date" value={payrollEmployee.start} onChange={(e) => setPayrollEmployee((p) => ({...p,start:e.target.value}))} /></Field>
            <div className="flex flex-wrap items-center gap-4 text-sm"><label className="flex items-center gap-2"><input type="checkbox" checked={payrollEmployee.nssfEligible} onChange={(e) => setPayrollEmployee((p) => ({...p,nssfEligible:e.target.checked}))} /> NSSF eligible</label><label className="flex items-center gap-2"><input type="checkbox" checked={payrollEmployee.multipleEmployers} onChange={(e) => setPayrollEmployee((p) => ({...p,multipleEmployers:e.target.checked}))} /> Multiple employers</label></div>
            <div className="md:col-span-2"><Button disabled={addPayrollEmployee.isPending || !payrollEmployee.profileId || !payrollEmployee.employeeRef.trim() || Number(payrollEmployee.gross)<=0} onClick={() => addPayrollEmployee.mutate()}>{addPayrollEmployee.isPending ? "Saving…" : "Save payroll profile"}</Button></div>
          </CardContent></Card> : <Notice text="Payroll setup is restricted to Finance payroll managers." />}
          <Card><CardContent className="p-5">
            <h2 className="mb-3 font-semibold">Payroll employees</h2>
            {(payrollSettings.data ?? []).length === 0 ? <Notice text="No employees have been configured for payroll yet." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Employee</th><th className="p-2">Ref</th><th className="p-2">Gross salary</th><th className="p-2">Residency</th><th className="p-2">NSSF</th><th className="p-2">Status</th>{canPayrollManage?<th className="p-2">Actions</th>:null}</tr></thead><tbody>{(payrollSettings.data ?? []).map((e) => <tr key={e.id} className="border-b"><td className="p-2">{(staffProfiles.data ?? []).find((p) => p.profile_id === e.profile_id)?.full_name ?? e.employee_ref}</td><td className="p-2">{e.employee_ref}</td><td className="p-2">{formatMoney(Number(e.gross_monthly_salary),e.currency)}</td><td className="p-2">{e.tax_residency}</td><td className="p-2">{e.nssf_eligible ? "Eligible" : "Not eligible"}</td><td className="p-2"><StatusPill status={e.active ? "active" : "inactive"} /></td>{canPayrollManage?<td className="p-2"><div className="flex gap-1"><Button size="sm" variant="outline" onClick={() => { const value=window.prompt(`New monthly gross salary for ${e.employee_ref}:`,String(e.gross_monthly_salary)); if(value===null)return; const amount=Number(value); if(!Number.isFinite(amount)||amount<=0){toast.error("Enter a valid positive salary.");return;} updatePayrollEmployee.mutate({id:e.id,gross:amount,active:e.active}); }}>Change salary</Button><Button size="sm" variant="outline" onClick={() => updatePayrollEmployee.mutate({id:e.id,gross:Number(e.gross_monthly_salary),active:!e.active})}>{e.active?"Deactivate":"Reactivate"}</Button></div></td>:null}</tr>)}</tbody></table></div>}
          </CardContent></Card>
          {canPayrollManage ? <Card><CardContent className="flex flex-wrap items-end gap-3 p-5"><Field label="Payroll month"><Input type="date" value={payrollPeriod} onChange={(e) => {
              const monthStart = e.target.value.slice(0,7)+"-01";
              setPayrollPeriod(monthStart);
              const [year,month] = monthStart.split("-").map(Number);
              setPayDate(new Date(year,month,5).toISOString().slice(0,10));
            }} /></Field><Field label="Pay date"><Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} /></Field><Button disabled={generatePayroll.isPending} onClick={() => generatePayroll.mutate()}>{generatePayroll.isPending ? "Calculating…" : "Generate payroll run"}</Button></CardContent></Card> : null}
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Payroll runs</h2>
            {(payrollRuns.data ?? []).length === 0 ? <Notice text="No payroll runs yet." /> : <div className="space-y-3">{(payrollRuns.data ?? []).map((run) => <div key={run.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"><div><p className="font-medium">{run.run_ref} · {formatDate(run.period_start)} to {formatDate(run.period_end)}</p><p className="text-xs text-muted-foreground">{run.employee_count} employees · Gross {formatMoney(Number(run.gross_total),run.currency)} · PAYE {formatMoney(Number(run.paye_total),run.currency)} · Net {formatMoney(Number(run.net_total),run.currency)}</p><p className="mt-1"><StatusPill status={run.status} /></p></div><div className="flex flex-wrap gap-2">{canPayrollManage && run.status==="draft" ? <Button size="sm" onClick={() => payrollAction.mutate({id:run.id,action:"submit"})}>Submit</Button> : null}{canPayrollApprove && run.status==="submitted" ? <><Button size="sm" onClick={() => payrollAction.mutate({id:run.id,action:"approve"})}>Approve</Button><Button size="sm" variant="outline" onClick={() => payrollAction.mutate({id:run.id,action:"reject"})}>Reject</Button></> : null}{canManagePayments && run.status==="approved" && run.journal_entry_id && payrollJournals.data?.some((j) => j.id===run.journal_entry_id && j.status==="posted") ? <Button size="sm" variant="outline" onClick={() => payrollAction.mutate({id:run.id,action:"batch"})}>Prepare payment batch</Button> : null}</div></div>)}</div>}
          </CardContent></Card>
          {canPaymentsView ? <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Payroll payment batches</h2><p className="mb-3 text-xs text-muted-foreground">The CSV is a payment schedule and reconciliation file. It contains payee names and payroll references, not bank account routing instructions. Kalexi does not initiate bank or mobile-money transfers.</p>
            {(paymentBatches.data ?? []).filter((b) => b.batch_type==="payroll").map((b) => (
              <div key={b.id} className="border-b py-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <div><p className="font-medium">{b.batch_ref}</p><p className="text-xs text-muted-foreground">{b.item_count} payees · {formatMoney(Number(b.total_amount),b.currency)}</p><StatusPill status={b.status} /></div>
                  <div className="flex gap-2">
                    {canManagePayments && b.status==="draft" ? <Button size="sm" onClick={() => batchAction.mutate({id:b.id,action:"submit"})}>Submit batch</Button> : null}
                    {allows(access,"finance.payments.approve") && b.status==="submitted" ? <><Button size="sm" onClick={() => batchAction.mutate({id:b.id,action:"approve"})}>Approve</Button><Button size="sm" variant="outline" onClick={() => batchAction.mutate({id:b.id,action:"reject"})}>Reject</Button></> : null}
                    {canManagePayments && b.status==="approved" ? <Button size="sm" disabled={exportPayrollBatch.isPending} onClick={() => exportPayrollBatch.mutate({id:b.id,batch_ref:b.batch_ref})}>Download payment register CSV</Button> : null}
                  </div>
                </div>
                {["exported","processing","partially_paid","paid","failed"].includes(b.status) ? <div className="mt-3 space-y-2">
                  {(batchItems.data ?? []).filter((item) => item.batch_id===b.id).map((item) => (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/30 p-2 text-xs">
                      <div><p className="font-medium">{item.payee_name} · {formatMoney(Number(item.amount),item.currency)}</p><p className="text-muted-foreground">{item.payee_reference || "No payee reference"} · {item.provider_reference || item.failure_reason || item.status}</p><StatusPill status={item.status} /></div>
                      {canManagePayments && ["queued","processing"].includes(item.status) ? <div className="flex gap-1">
                        <Button size="sm" variant="outline" onClick={() => { const reference=window.prompt("Enter the bank/provider transaction reference for this payment:"); if(reference && reference.trim().length>=3) recordBatchItemResult.mutate({itemId:item.id,result:"paid",reference:reference.trim()}); }}>Mark paid</Button>
                        <Button size="sm" variant="outline" onClick={() => { const reason=window.prompt("Why did this payment fail?"); if(reason && reason.trim().length>=3) recordBatchItemResult.mutate({itemId:item.id,result:"failed",reason:reason.trim()}); }}>Mark failed</Button>
                      </div> : null}
                    </div>
                  ))}
                </div> : null}
              </div>
            ))}
          </CardContent></Card> : null}
        </TabsContent>

        <TabsContent value="tax" className="space-y-4">
          {canTaxManage ? <Card><CardContent className="grid gap-3 p-5 md:grid-cols-2"><div className="md:col-span-2"><h2 className="font-semibold">Record tax or statutory obligation</h2><p className="text-xs text-muted-foreground">Enter the assessed or confirmed amount. Do not use this form as a substitute for filing with URA or NSSF.</p></div>
            <Field label="Obligation type"><Select value={taxForm.type} onValueChange={(v) => setTaxForm((p) => ({...p,type:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["PAYE","NSSF","VAT","WHT","Corporate income tax","Local service tax","Other"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Amount"><Input type="number" min="0" step="0.01" value={taxForm.amount} onChange={(e) => setTaxForm((p) => ({...p,amount:e.target.value}))} /></Field>
            <Field label="Period start"><Input type="date" value={taxForm.periodStart} onChange={(e) => setTaxForm((p) => ({...p,periodStart:e.target.value}))} /></Field>
            <Field label="Period end"><Input type="date" value={taxForm.periodEnd} onChange={(e) => setTaxForm((p) => ({...p,periodEnd:e.target.value}))} /></Field>
            <Field label="Due date"><Input type="date" value={taxForm.dueOn} onChange={(e) => setTaxForm((p) => ({...p,dueOn:e.target.value}))} /></Field>
            <Field label="Tax payable account"><Select value={taxForm.liabilityAccountId} onValueChange={(v) => setTaxForm((p) => ({...p,liabilityAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select liability account" /></SelectTrigger><SelectContent>{liabilityAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Offset / recognition account"><Select value={taxForm.counterAccountId} onValueChange={(v) => setTaxForm((p) => ({...p,counterAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select expense, asset or income account" /></SelectTrigger><SelectContent>{(accounts.data ?? []).filter((a) => ["asset","expense","income"].includes(a.account_type)).map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field>
            <Field label="Notes"><Input value={taxForm.notes} onChange={(e) => setTaxForm((p) => ({...p,notes:e.target.value}))} /></Field>
            <p className="md:col-span-2 text-xs text-muted-foreground">The tax liability will be posted to the ledger only after its accrual journal is independently approved. Payroll-generated PAYE and NSSF obligations are linked automatically to their payroll journal.</p>
            <div className="md:col-span-2"><Button disabled={createTax.isPending || Number(taxForm.amount)<=0 || !taxForm.liabilityAccountId || !taxForm.counterAccountId} onClick={() => createTax.mutate()}>Submit tax obligation for approval</Button></div>
          </CardContent></Card> : null}
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Tax and statutory obligations</h2>
            {(taxObligations.data ?? []).length === 0 ? <Notice text="No tax obligations have been recorded." /> : <div className="space-y-3">{(taxObligations.data ?? []).map((t) => <div key={t.id} className="rounded-lg border p-3"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-medium">{t.obligation_ref} · {t.obligation_type}</p><p className="text-xs text-muted-foreground">{formatDate(t.period_start)} to {formatDate(t.period_end)} · Due {formatDate(t.due_on)}</p></div><StatusPill status={t.status} /></div><p className="mt-2 text-sm">{formatMoney(Number(t.amount_paid),t.currency)} approved and paid of {formatMoney(Number(t.amount),t.currency)} · Balance before pending payments {formatMoney(Number(t.amount)-Number(t.amount_paid),t.currency)}</p>{(pendingTaxPayments.get(t.id) ?? 0)>0 ? <p className="mt-1 text-xs text-amber-700">Pending journal approval: {formatMoney(pendingTaxPayments.get(t.id) ?? 0,t.currency)} · Not yet counted as paid</p> : null}{canTaxManage && ["outstanding","partially_paid"].includes(t.status) ? <div className="mt-3 flex flex-wrap items-end gap-2"><Field label="Payment amount"><Input type="number" min="0.01" step="0.01" value={taxPayment.id===t.id?taxPayment.amount:""} onChange={(e) => setTaxPayment((p) => ({...p,id:t.id,amount:e.target.value}))} /></Field><Field label="Paid on"><Input type="date" value={taxPayment.id===t.id?taxPayment.paidOn:today} onChange={(e) => setTaxPayment((p) => ({...p,id:t.id,paidOn:e.target.value}))} /></Field><Field label="Payment reference"><Input value={taxPayment.id===t.id?taxPayment.reference:""} onChange={(e) => setTaxPayment((p) => ({...p,id:t.id,reference:e.target.value}))} /></Field><Button size="sm" disabled={payTax.isPending || taxPayment.id!==t.id || Number(taxPayment.amount)<=0 || taxPayment.reference.trim().length<3} onClick={() => payTax.mutate()}>Record payment</Button></div> : null}</div>)}</div>}
          </CardContent></Card>
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Tax payment history and approval status</h2>
            {(taxPayments.data ?? []).length===0 ? <Notice text="No tax payments have been recorded." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Payment reference</th><th className="p-2">Obligation</th><th className="p-2">Date</th><th className="p-2">Amount</th><th className="p-2">Status</th></tr></thead><tbody>{(taxPayments.data ?? []).map((p)=><tr key={p.id} className="border-b"><td className="p-2">{p.payment_reference}</td><td className="p-2">{(taxObligations.data ?? []).find((o)=>o.id===p.obligation_id)?.obligation_ref ?? "Tax obligation"}</td><td className="p-2">{formatDate(p.paid_on)}</td><td className="p-2">{formatMoney(Number(p.amount),"UGX")}</td><td className="p-2"><StatusPill status={p.status}/></td></tr>)}</tbody></table></div>}
            <p className="mt-2 text-xs text-muted-foreground">Only payments with a posted settlement journal reduce the tax balance. Pending, rejected and reversed payments remain visible here but are not counted as paid.</p>
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="services" className="space-y-4">
          {canConfigure && editingService ? <Card><CardContent className="grid gap-3 p-5 md:grid-cols-2">
            <div className="md:col-span-2"><h2 className="font-semibold">Edit service and pricing</h2><p className="text-xs text-muted-foreground">Changes apply to future quotations. Previously issued quotations retain their original terms and amounts.</p></div>
            <Field label="Service code"><Input value={editingService.code} onChange={(e) => setEditingService((p) => p ? {...p,code:e.target.value} : p)} /></Field>
            <Field label="Service name"><Input value={editingService.name} onChange={(e) => setEditingService((p) => p ? {...p,name:e.target.value} : p)} /></Field>
            <Field label="Category"><Input value={editingService.category} onChange={(e) => setEditingService((p) => p ? {...p,category:e.target.value} : p)} /></Field>
            <Field label="Default price / rate"><Input type="number" min="0" step="0.01" value={editingService.price} onChange={(e) => setEditingService((p) => p ? {...p,price:e.target.value} : p)} /></Field>
            <Field label="Currency"><Select value={editingService.currency} onValueChange={(v) => setEditingService((p) => p ? {...p,currency:v} : p)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="UGX">UGX</SelectItem><SelectItem value="USD">USD</SelectItem><SelectItem value="KES">KES</SelectItem><SelectItem value="EUR">EUR</SelectItem></SelectContent></Select></Field>
            <Field label="Billing unit"><Select value={editingService.billingUnit} onValueChange={(v) => setEditingService((p) => p ? {...p,billingUnit:v} : p)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="per_service">Per service</SelectItem><SelectItem value="per_day">Per day</SelectItem><SelectItem value="per_month">Per month</SelectItem><SelectItem value="per_transaction">Per transaction</SelectItem><SelectItem value="percentage">Percentage</SelectItem></SelectContent></Select></Field>
            <Field label="Description"><Input value={editingService.description} onChange={(e) => setEditingService((p) => p ? {...p,description:e.target.value} : p)} /></Field>
            <Field label="Payment terms"><Input value={editingService.terms} onChange={(e) => setEditingService((p) => p ? {...p,terms:e.target.value} : p)} /></Field>
            <div className="md:col-span-2 flex flex-wrap gap-4 text-sm">
              <span className="font-medium">Accepted payment methods:</span>
              {METHODS.map((method) => <label key={method} className="flex items-center gap-2"><input type="checkbox" checked={editingService.paymentMethods.includes(method)} onChange={(e) => setEditingService((p) => p ? {...p,paymentMethods:e.target.checked ? [...p.paymentMethods,method] : p.paymentMethods.filter((v) => v!==method)} : p)} />{labelMethod(method)}</label>)}
            </div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={editingService.allowCustomPrice} onChange={(e) => setEditingService((p) => p ? {...p,allowCustomPrice:e.target.checked} : p)} /> Allow authorised staff to enter a different agreed quotation</label>
            <div className="md:col-span-2 flex gap-2"><Button disabled={updateServiceDetails.isPending} onClick={() => updateServiceDetails.mutate()}>{updateServiceDetails.isPending ? "Saving…" : "Save service changes"}</Button><Button type="button" variant="outline" onClick={() => setEditingService(null)}>Cancel</Button></div>
          </CardContent></Card> : null}
          {canConfigure ? <Card><CardContent className="grid gap-3 p-5 md:grid-cols-2"><div className="md:col-span-2"><h2 className="font-semibold">Add a billable service</h2><p className="text-xs text-muted-foreground">Create as many service entries as the company needs. Give each service or rate its own code, amount, currency, billing unit, category, payment terms and accepted payment methods. Enable custom pricing only when authorised staff may agree a different quotation.</p></div>
            <Field label="Service code"><Input value={service.code} onChange={(e) => setService((p) => ({...p,code:e.target.value}))} /></Field>
            <Field label="Service name"><Input value={service.name} onChange={(e) => setService((p) => ({...p,name:e.target.value}))} /></Field>
            <Field label="Category"><Input value={service.category} onChange={(e) => setService((p) => ({...p,category:e.target.value}))} /></Field>
            <Field label="Default price"><Input type="number" min="0" step="0.01" value={service.price} onChange={(e) => setService((p) => ({...p,price:e.target.value}))} /></Field>
            <Field label="Currency"><Select value={service.currency} onValueChange={(v) => setService((p) => ({...p,currency:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="UGX">UGX</SelectItem><SelectItem value="USD">USD</SelectItem><SelectItem value="KES">KES</SelectItem><SelectItem value="EUR">EUR</SelectItem></SelectContent></Select></Field>
            <Field label="Billing unit"><Select value={service.billingUnit} onValueChange={(v) => setService((p) => ({...p,billingUnit:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="per_service">Per service</SelectItem><SelectItem value="per_day">Per day</SelectItem><SelectItem value="per_month">Per month</SelectItem><SelectItem value="per_transaction">Per transaction</SelectItem><SelectItem value="percentage">Percentage</SelectItem></SelectContent></Select></Field>
            <Field label="Description"><Input value={service.description} onChange={(e) => setService((p) => ({...p,description:e.target.value}))} /></Field>
            <Field label="Payment terms"><Input value={service.terms} onChange={(e) => setService((p) => ({...p,terms:e.target.value}))} /></Field>
            <div className="md:col-span-2 flex flex-wrap gap-4 text-sm">
              <span className="font-medium">Accepted payment methods:</span>
              {METHODS.map((method) => <label key={method} className="flex items-center gap-2"><input type="checkbox" checked={service.paymentMethods.includes(method)} onChange={(e) => setService((p) => ({...p,paymentMethods:e.target.checked ? [...p.paymentMethods,method] : p.paymentMethods.filter((v) => v!==method)}))} />{labelMethod(method)}</label>)}
            </div>
            <label className="md:col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={service.allowCustomPrice} onChange={(e) => setService((p) => ({...p,allowCustomPrice:e.target.checked}))} /> Allow authorised staff to enter a different agreed quotation</label>
            <div className="md:col-span-2"><Button disabled={createService.isPending || !service.code.trim() || !service.name.trim() || !service.price || Number(service.price)<0 || service.paymentMethods.length===0} onClick={() => createService.mutate()}>Add service to catalogue</Button></div>
          </CardContent></Card> : <Notice text="Only Finance configuration administrators can change service names and prices." />}
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Service catalogue</h2>{(services.data ?? []).length===0 ? <Notice text="No services have been configured. Add the company's approved services and prices above." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Service</th><th className="p-2">Category</th><th className="p-2">Price</th><th className="p-2">Payment methods</th><th className="p-2">Status</th>{canConfigure?<th className="p-2">Action</th>:null}</tr></thead><tbody>{(services.data ?? []).map((s) => <tr key={s.id} className="border-b"><td className="p-2"><p className="font-medium">{s.name}</p><p className="text-xs text-muted-foreground">{s.service_code} · {s.billing_unit}</p>{s.description ? <p className="mt-1 max-w-md text-xs text-muted-foreground">{s.description}</p> : null}{s.payment_terms ? <p className="mt-1 text-xs text-muted-foreground">Terms: {s.payment_terms}</p> : null}</td><td className="p-2">{s.category}</td><td className="p-2">{formatMoney(Number(s.default_price),s.currency)}</td><td className="p-2">{s.payment_methods.map(labelMethod).join(", ")}</td><td className="p-2"><StatusPill status={s.is_active?"active":"inactive"} /></td>{canConfigure?<td className="p-2"><div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" onClick={() => setEditingService({id:s.id,code:s.service_code,name:s.name,category:s.category,description:s.description ?? "",price:String(s.default_price),currency:s.currency,billingUnit:s.billing_unit,terms:s.payment_terms ?? "",paymentMethods:[...(s.payment_methods ?? [])],allowCustomPrice:s.allow_custom_price})}>Edit details</Button><Button size="sm" variant="outline" onClick={() => toggleService.mutate({id:s.id,is_active:s.is_active})}>{s.is_active?"Deactivate":"Activate"}</Button></div></td>:null}</tr>)}</tbody></table></div>}</CardContent></Card>
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Client service quotations</h2>
            {(serviceQuotes.data ?? []).length===0 ? <Notice text="No service quotations have been attached to client registrations yet." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Client</th><th className="p-2">Service</th><th className="p-2">Quoted amount</th><th className="p-2">Payment method</th><th className="p-2">Date</th><th className="p-2">Status</th></tr></thead><tbody>{(serviceQuotes.data ?? []).map((q)=><tr key={q.id} className="border-b"><td className="p-2">{(quotedClients.data ?? []).find((client)=>client.id===q.client_id)?.full_name ?? "Client"}<p className="text-xs text-muted-foreground">{(quotedClients.data ?? []).find((client)=>client.id===q.client_id)?.client_ref ?? ""}</p></td><td className="p-2">{q.service_name_snapshot}<p className="text-xs text-muted-foreground">{q.service_code_snapshot}</p></td><td className="p-2">{formatMoney(Number(q.amount),q.currency)}</td><td className="p-2">{labelMethod(q.payment_method)}</td><td className="p-2">{formatDate(q.created_at)}</td><td className="p-2"><StatusPill status={q.status}/></td></tr>)}</tbody></table></div>}
          </CardContent></Card>
        </TabsContent>

        <TabsContent value="assets" className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2"><Metric label="Assets in posted ledger" value={formatMoney(totals.assets,"UGX")} /><Metric label="Liabilities in posted ledger" value={formatMoney(totals.liabilities,"UGX")} /></div>
          {canManageBalanceSheet ? <div className="grid gap-4 xl:grid-cols-2">
            <Card><CardContent className="grid gap-3 p-5"><h2 className="font-semibold">Register an asset</h2><Field label="Asset name"><Input value={asset.name} onChange={(e) => setAsset((p) => ({...p,name:e.target.value}))} /></Field><Field label="Asset type"><Select value={asset.type} onValueChange={(v) => setAsset((p) => ({...p,type:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["equipment","computer","furniture","vehicle","property","inventory","other"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></Field><Field label="Description"><Input value={asset.description} onChange={(e) => setAsset((p) => ({...p,description:e.target.value}))} /></Field><Field label="Acquisition date"><Input type="date" value={asset.acquiredOn} onChange={(e) => setAsset((p) => ({...p,acquiredOn:e.target.value}))} /></Field><Field label="Acquisition cost (UGX)"><Input type="number" min="0.01" step="0.01" value={asset.cost} onChange={(e) => setAsset((p) => ({...p,cost:e.target.value}))} /></Field><Field label="Asset account"><Select value={asset.assetAccountId} onValueChange={(v) => setAsset((p) => ({...p,assetAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select asset account" /></SelectTrigger><SelectContent>{assetAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Funding account"><Select value={asset.fundingAccountId} onValueChange={(v) => setAsset((p) => ({...p,fundingAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select cash, liability or equity account" /></SelectTrigger><SelectContent>{fundingAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field><Field label="Location"><Input value={asset.location} onChange={(e) => setAsset((p) => ({...p,location:e.target.value}))} /></Field><Field label="Serial number"><Input value={asset.serial} onChange={(e) => setAsset((p) => ({...p,serial:e.target.value}))} /></Field><Button disabled={createAsset.isPending || !asset.name.trim() || Number(asset.cost)<=0 || !asset.assetAccountId || !asset.fundingAccountId} onClick={() => createAsset.mutate()}>Register asset</Button></CardContent></Card>
            <Card><CardContent className="grid gap-3 p-5"><h2 className="font-semibold">Register a liability</h2><Field label="Creditor / supplier"><Input value={liability.creditor} onChange={(e) => setLiability((p) => ({...p,creditor:e.target.value}))} /></Field><Field label="Liability type"><Select value={liability.type} onValueChange={(v) => setLiability((p) => ({...p,type:v}))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["supplier","loan","lease","tax","payroll","other"].map((v) => <SelectItem key={v} value={v}>{v}</SelectItem>)}</SelectContent></Select></Field><Field label="Description"><Input value={liability.description} onChange={(e) => setLiability((p) => ({...p,description:e.target.value}))} /></Field><Field label="Opening date"><Input type="date" value={liability.openedOn} onChange={(e) => setLiability((p) => ({...p,openedOn:e.target.value}))} /></Field><Field label="Due date"><Input type="date" value={liability.dueOn} onChange={(e) => setLiability((p) => ({...p,dueOn:e.target.value}))} /></Field><Field label="Amount (UGX)"><Input type="number" min="0.01" step="0.01" value={liability.amount} onChange={(e) => setLiability((p) => ({...p,amount:e.target.value}))} /></Field><Field label="Liability account"><Select value={liability.liabilityAccountId} onValueChange={(v) => setLiability((p) => ({...p,liabilityAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select liability account" /></SelectTrigger><SelectContent>{liabilityAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field><Field label="What was received / funded"><Select value={liability.counterAccountId} onValueChange={(v) => setLiability((p) => ({...p,counterAccountId:v}))}><SelectTrigger><SelectValue placeholder="Select asset or expense account" /></SelectTrigger><SelectContent>{liabilityCounterAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.account_code} · {a.name}</SelectItem>)}</SelectContent></Select></Field><Button disabled={createLiability.isPending || !liability.creditor.trim() || Number(liability.amount)<=0 || !liability.liabilityAccountId || !liability.counterAccountId} onClick={() => createLiability.mutate()}>Register liability</Button></CardContent></Card>
          </div> : <Notice text="Asset and liability register changes require Finance configuration and journal-creation permissions." />}
          <div className="grid gap-4 xl:grid-cols-2"><Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Asset register</h2>{(assets.data ?? []).length===0?<Notice text="No assets recorded."/>:<div className="space-y-2">{(assets.data ?? []).map((a)=><div key={a.id} className="flex justify-between gap-2 border-b py-2"><div><p className="font-medium">{a.asset_name}</p><p className="text-xs text-muted-foreground">{a.asset_ref} · {a.asset_type} · {formatDate(a.acquired_on)}</p><StatusPill status={a.status}/></div><p className="font-medium">{formatMoney(Number(a.cost),a.currency)}</p></div>)}</div>}</CardContent></Card>
            <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Liability register</h2>{(liabilities.data ?? []).length===0?<Notice text="No liabilities recorded."/>:<div className="space-y-2">{(liabilities.data ?? []).map((l)=><div key={l.id} className="flex justify-between gap-2 border-b py-2"><div><p className="font-medium">{l.creditor_name}</p><p className="text-xs text-muted-foreground">{l.liability_ref} · {l.liability_type} · Due {l.due_on?formatDate(l.due_on):"Not set"}</p><StatusPill status={l.status}/></div><div className="text-right"><p className="font-medium">{formatMoney(liabilityAvailable(l),l.currency)}</p><p className="text-xs text-muted-foreground">outstanding</p></div></div>)}</div>}</CardContent></Card></div>
        </TabsContent>

        <TabsContent value="performance" className="space-y-4">
          {metrics.data ? <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Metric label="Posted revenue · month to date" value={formatMoney(Number(metrics.data.revenue),metrics.data.currency)} /><Metric label="Posted expenses · month to date" value={formatMoney(Number(metrics.data.expenses),metrics.data.currency)} /><Metric label="Net profit / (loss)" value={formatMoney(Number(metrics.data.net_profit),metrics.data.currency)} /><Metric label="Profit margin" value={metrics.data.profit_margin_pct===null?"Not available":metrics.data.profit_margin_pct.toFixed(2)+"%"} /><Metric label="Ledger cash balance" value={formatMoney(Number(metrics.data.cash_balance_ledger),metrics.data.currency)} /><Metric label="Cash inflows" value={formatMoney(Number(metrics.data.cash_inflows),metrics.data.currency)} /><Metric label="Cash outflows" value={formatMoney(Number(metrics.data.cash_outflows),metrics.data.currency)} /><Metric label="Cash runway" value={metrics.data.cash_runway_months_ledger===null?"Not available":metrics.data.cash_runway_months_ledger.toFixed(2)+" months"} /></div> : <Notice text={metrics.isError?"Management metrics could not be loaded. Check finance reporting permissions and the ledger.":"Loading posted-ledger performance…"} />}
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Monthly performance trend</h2>
            {(metrics.data?.monthly ?? []).length===0 ? <Notice text="No monthly posted-journal trend is available yet." /> : <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Month</th><th className="p-2 text-right">Revenue</th><th className="p-2 text-right">Expenses</th><th className="p-2 text-right">Net profit</th><th className="p-2 text-right">Net cash flow</th></tr></thead><tbody>{(metrics.data?.monthly ?? []).map((m)=><tr key={m.month} className="border-b"><td className="p-2">{m.month}</td><td className="p-2 text-right">{formatMoney(Number(m.revenue),metrics.data.currency)}</td><td className="p-2 text-right">{formatMoney(Number(m.expenses),metrics.data.currency)}</td><td className="p-2 text-right">{formatMoney(Number(m.net_profit),metrics.data.currency)}</td><td className="p-2 text-right">{formatMoney(Number(m.net_cash_flow),metrics.data.currency)}</td></tr>)}</tbody></table></div>}
          </CardContent></Card>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Revenue drivers this month</h2>{revenueDrivers.length===0?<Notice text="No posted revenue journal lines were found for this month."/>:<div className="space-y-2">{revenueDrivers.map((d)=><div key={d.name} className="flex justify-between gap-3 border-b py-2"><span>{d.name}</span><span className="font-medium">{formatMoney(d.amount,metrics.data?.currency ?? "UGX")}</span></div>)}</div>}</CardContent></Card>
            <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Expense drivers this month</h2>{expenseDrivers.length===0?<Notice text="No posted expense journal lines were found for this month."/>:<div className="space-y-2">{expenseDrivers.map((d)=><div key={d.name} className="flex justify-between gap-3 border-b py-2"><span>{d.name}</span><span className="font-medium">{formatMoney(d.amount,metrics.data.currency)}</span></div>)}</div>}</CardContent></Card>
          </div>
          {metrics.data ? <Card><CardContent className="space-y-3 p-5"><h2 className="font-semibold">How to interpret this report</h2><p className="text-sm text-muted-foreground">{metrics.data.profit_basis_warning}</p><p className="text-sm text-muted-foreground">{metrics.data.cash_basis_warning}</p><p className="text-sm">The report is based on posted journal entries only. Pending approvals, draft payroll, invoices that have not been journaled and unrecorded payments do not count as recognized revenue or expense.</p></CardContent></Card> : null}
          <Card><CardContent className="p-5"><h2 className="mb-3 font-semibold">Balance-sheet accounts</h2>{(balances.data ?? []).filter((b)=>["asset","liability","equity"].includes(b.account_type)).length===0?<Notice text="No posted asset, liability or equity balances are available yet."/>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th className="p-2">Code</th><th className="p-2">Account</th><th className="p-2">Type</th><th className="p-2 text-right">Balance</th></tr></thead><tbody>{(balances.data ?? []).filter((b)=>["asset","liability","equity"].includes(b.account_type)).map((b)=><tr key={b.account_id} className="border-b"><td className="p-2">{b.account_code}</td><td className="p-2">{b.account_name}</td><td className="p-2 capitalize">{b.account_type}</td><td className="p-2 text-right">{formatMoney(Number(b.balance),b.base_currency)}</td></tr>)}</tbody></table></div>}</CardContent></Card>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function Metric({label,value}:{label:string;value:string}) {
  return <Card><CardContent className="p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></CardContent></Card>;
}
function Field({label,children}:{label:string;children:ReactNode}) {
  return <div className="space-y-1.5"><Label>{label}</Label>{children}</div>;
}
function Notice({text}:{text:string}) {
  return <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{text}</p>;
}
function labelMethod(method:string) {
  return ({bank_transfer:"Bank transfer",mobile_money:"Mobile money",cash:"Cash",cheque:"Cheque",card:"Card",other:"Other"} as Record<string,string>)[method] ?? method;
}
function labelCategory(category:string) {
  return (CATEGORIES.find(([value])=>value===category)?.[1]) ?? category;
}
