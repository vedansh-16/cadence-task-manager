import { forwardRef, useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import styles from './Input.module.css';

export function FormField({ label, htmlFor, required, error, hint, children }) {
  return (
    <div className={styles.field}>
      {label ? (
        <label className={styles.label} htmlFor={htmlFor}>
          {label}
          {required ? <span className={styles.required}>*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <span className={styles.errorText} role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className={styles.hint}>{hint}</span>
      ) : null}
    </div>
  );
}

export const Input = forwardRef(function Input(
  { label, error, hint, required, type = 'text', id: providedId, className = '', ...props },
  ref
) {
  const autoId = useId();
  const id = providedId || autoId;
  const [showPassword, setShowPassword] = useState(false);
  const isPassword = type === 'password';
  const inputType = isPassword ? (showPassword ? 'text' : 'password') : type;

  const inputEl = (
    <input
      ref={ref}
      id={id}
      type={inputType}
      aria-invalid={Boolean(error) || undefined}
      className={`${styles.input} ${error ? styles.hasError : ''} ${className}`}
      {...props}
    />
  );

  return (
    <FormField label={label} htmlFor={id} required={required} error={error} hint={hint}>
      {isPassword ? (
        <div className={styles.passwordWrap}>
          {inputEl}
          <button
            type="button"
            className={styles.passwordToggle}
            onClick={() => setShowPassword((prev) => !prev)}
            aria-label={showPassword ? 'Hide password' : 'Show password'}
          >
            {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </div>
      ) : (
        inputEl
      )}
    </FormField>
  );
});

export const Textarea = forwardRef(function Textarea(
  { label, error, hint, required, id: providedId, className = '', ...props },
  ref
) {
  const autoId = useId();
  const id = providedId || autoId;
  return (
    <FormField label={label} htmlFor={id} required={required} error={error} hint={hint}>
      <textarea
        ref={ref}
        id={id}
        aria-invalid={Boolean(error) || undefined}
        className={`${styles.textarea} ${error ? styles.hasError : ''} ${className}`}
        {...props}
      />
    </FormField>
  );
});

export const Select = forwardRef(function Select(
  { label, error, hint, required, id: providedId, children, className = '', ...props },
  ref
) {
  const autoId = useId();
  const id = providedId || autoId;
  return (
    <FormField label={label} htmlFor={id} required={required} error={error} hint={hint}>
      <select
        ref={ref}
        id={id}
        aria-invalid={Boolean(error) || undefined}
        className={`${styles.select} ${error ? styles.hasError : ''} ${className}`}
        {...props}
      >
        {children}
      </select>
    </FormField>
  );
});
