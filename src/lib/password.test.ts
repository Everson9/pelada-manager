import { PASSWORD_MIN_LENGTH, PASSWORD_REQUIREMENTS_MESSAGE, passwordValidationError } from './password';

describe('passwordValidationError', () => {
  it('rejects passwords shorter than the minimum', () => {
    expect(passwordValidationError('1234567')).toBe(`A senha precisa ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres.`);
  });

  it('rejects an eight-character password without every required character class', () => {
    expect(passwordValidationError('Abc12345')).toBe(PASSWORD_REQUIREMENTS_MESSAGE);
  });

  it('accepts a strong password with the minimum length', () => {
    expect(passwordValidationError('Abc!2345')).toBeNull();
  });
});
