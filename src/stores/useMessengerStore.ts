import { create } from 'zustand';
import { messengerSyncService } from '../services/messaging/MessengerSyncService';
export const useMessengerStore = create(() => ({ messengersState: messengerSyncService.getState() }));
