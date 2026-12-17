export interface CategorySpendItem {
  categoryId: string | null;
  categoryName: string;
  color: string;
  icon: string;
  amount: number;
  percentage: number;
  monthlyLimit: number | null;
  limitUsagePercent: number | null;
  limitStatus: 'ok' | 'warning' | 'exceeded' | 'none';
}

export interface DailySpendPoint {
  day: number;
  date: string; // YYYY-MM-DD
  expense: number;
  income: number;
}

export interface MonthlySummary {
  month: string; // YYYY-MM
  currency: string;
  availableCurrencies: string[];
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  prevTotalIncome: number;
  prevTotalExpense: number;
  prevNetBalance: number;
  incomeChangePercent: number | null;
  expenseChangePercent: number | null;
  netChangeDelta: number;
  byCategory: CategorySpendItem[];
  dailySeries: DailySpendPoint[];
  budgetProgress: CategorySpendItem[];
  overallBudgetLimit: number | null;
  overallBudgetSource: 'month_override' | 'default' | 'categories' | 'none';
  overallBudgetUsagePercent: number | null;
  overallBudgetStatus: 'ok' | 'warning' | 'exceeded' | 'none';
}
