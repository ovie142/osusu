import { supabase } from './supabase.js';

export const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];

// Shrinks large photos to at most 1600 px wide JPEG so uploads are quick on phones.
// Anything the browser can't draw (PDF, some HEIC) is uploaded as it is.
export async function compressImage(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 600 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export function checkReceiptFile(file) {
  if (!file) return null;
  if (!ALLOWED.includes(file.type)) return 'Please choose a photo (JPG, PNG, HEIC) or a PDF.';
  return null;
}

// Uploads into <circle>/<round>/<me>/<random>.<ext> and returns that path.
export async function uploadReceipt(circleId, round, userId, original) {
  const bad = checkReceiptFile(original);
  if (bad) throw new Error(bad);
  const file = await compressImage(original);
  if (file.size > MAX_RECEIPT_BYTES) throw new Error('That file is over 5 MB. Try a screenshot instead.');
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif', 'application/pdf': 'pdf' }[file.type];
  const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now());
  const path = `${circleId}/${round}/${userId}/${id}.${ext}`;
  const { error } = await supabase.storage.from('receipts').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

// A short-lived private link (10 minutes) that only circle members can get.
export async function receiptUrl(path) {
  const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

export async function removeReceipt(path) {
  if (path) await supabase.storage.from('receipts').remove([path]);
}
