export default function AdminLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col items-center justify-center py-20 gap-3"
    >
      <div
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-blue-600"
      />
      <span className="text-sm text-gray-600">Loading...</span>
    </div>
  );
}
