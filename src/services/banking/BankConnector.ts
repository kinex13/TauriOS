/**
 * Abstract contract for future real bank API integrations
 * (e.g., Monobank API, PrivatBank API, OpenBanking / PSD2, Plaid).
 */

export interface ExternalBankAccount {
  externalId: string;
  name: string;
  currency: string;
  balance: number;
  iban?: string;
  maskedPan?: string;
}

export interface ExternalBankTransaction {
  externalId: string;
  accountExternalId: string;
  occurredAt: string; // ISO UTC
  amount: number; // positive amount
  type: 'income' | 'expense';
  currency: string;
  description: string;
  mcc?: number;
}

export interface BankConnectionConfig {
  providerId: string;
  apiToken?: string;
  oauthAccessToken?: string;
  oauthRefreshToken?: string;
}

export interface BankConnector {
  readonly providerId: string;
  readonly displayName: string;
  readonly supportsRealtimeWebhooks: boolean;

  testConnection(config: BankConnectionConfig): Promise<boolean>;
  fetchAccounts(config: BankConnectionConfig): Promise<ExternalBankAccount[]>;
  fetchTransactions(
    config: BankConnectionConfig,
    accountExternalId: string,
    fromIso: string,
    toIso: string
  ): Promise<ExternalBankTransaction[]>;
}

/**
 * Placeholder connector illustrating how concrete providers will be registered.
 */
export class MockBankConnector implements BankConnector {
  readonly providerId = 'mock-openbanking';
  readonly displayName = 'OpenBanking / Monobank (скоро)';
  readonly supportsRealtimeWebhooks = false;

  async testConnection(): Promise<boolean> {
    return false;
  }

  async fetchAccounts(): Promise<ExternalBankAccount[]> {
    return [];
  }

  async fetchTransactions(): Promise<ExternalBankTransaction[]> {
    return [];
  }
}

import { monobankConnector } from './MonobankConnector';
import { privatBankConnector } from './PrivatBankConnector';

export const availableBankConnectors: BankConnector[] = [
  monobankConnector,
  privatBankConnector,
  new MockBankConnector(),
];
