import { Link } from "react-router-dom";

interface Props {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function LegalAgreementCheckbox({ id, checked, onChange }: Props) {
  return (
    <label htmlFor={id} className="flex items-start gap-2 text-xs leading-relaxed text-ink-600">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 rounded border-ink-300 text-ink-900 focus:ring-ink-400"
      />
      <span>
        我已阅读并同意
        <Link to="/privacy" className="mx-0.5 font-medium text-ink-900 underline" target="_blank" rel="noopener noreferrer">
          《隐私政策》
        </Link>
        和
        <Link to="/terms" className="mx-0.5 font-medium text-ink-900 underline" target="_blank" rel="noopener noreferrer">
          《用户协议》
        </Link>
      </span>
    </label>
  );
}
