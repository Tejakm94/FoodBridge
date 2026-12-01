import { demoSeed } from '../data/demo';

export const isDemo = true;
export const loadWorkspace = async () => structuredClone(demoSeed);
export const signIn = async () => { throw new Error('This demo does not use accounts.'); };
export const signUp = async () => { throw new Error('This demo does not create accounts.'); };
export const createDonation = async () => { throw new Error('This demo is read-only.'); };
export const createRequest = async () => { throw new Error('This demo is read-only.'); };
export const allocateDonation = async () => { throw new Error('This demo is read-only.'); };
export const advanceDelivery = async () => { throw new Error('This demo is read-only.'); };
export const verifyOrganization = async () => { throw new Error('This demo is read-only.'); };
export const photoUrl = async () => null;
