export default function ProviderLogo({ gh }: { gh: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      className="size-5"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d={
          gh
            ? "M9 22v-4c-4 1-4-2-6-2m12 6v-4a4 4 0 0 0-1-3c4-.5 7-2 7-7a6 6 0 0 0-1-3l-.2-4L16 3Q12 2 8 3L4 1v4Q1 10 5 13q2 2 5 2a4 4 0 0 0-1 3"
            : "M2 13 5 2l3 7h8l3-7 3 11-10 9z"
        }
      />
    </svg>
  );
}
