import React, { useEffect, useState } from 'react';

interface ConfirmButtonProps {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  className: string;
}

/**
 * Borrado en dos pulsaciones. No usa window.confirm porque puede quedar
 * bloqueado dentro de un iframe aislado.
 */
export const ConfirmButton: React.FC<ConfirmButtonProps> = ({
  label,
  confirmLabel,
  onConfirm,
  className,
}) => {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(timer);
  }, [armed]);

  return (
    <button
      type="button"
      onClick={(e) => {
        // El segundo clic de un doble clic no cuenta como confirmación
        if (e.detail > 1) return;
        if (!armed) {
          setArmed(true);
          return;
        }
        setArmed(false);
        onConfirm();
      }}
      className={className}
    >
      {armed ? confirmLabel : label}
    </button>
  );
};
