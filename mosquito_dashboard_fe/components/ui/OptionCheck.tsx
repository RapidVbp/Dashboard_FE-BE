import { CircleCheck } from "lucide-react";

/** Row classes + check for a selectable dropdown option (matches native selects in globals.css). */
export const optionRowClass = (selected: boolean) =>
  `flex w-full items-center gap-6 rounded-xl px-3.5 py-2.5 text-left text-sm cursor-pointer transition-colors ${
    selected ? "bg-[#e6f1fb] font-medium text-[#0f2a3d]" : "text-gray-700 hover:bg-[#f3f6f9]"
  }`;

export default function OptionCheck({ selected }: { selected: boolean }) {
  return (
    <CircleCheck
      size={18}
      aria-hidden="true"
      className={`ml-auto shrink-0 text-[#0f2a3d] ${selected ? "" : "invisible"}`}
    />
  );
}
