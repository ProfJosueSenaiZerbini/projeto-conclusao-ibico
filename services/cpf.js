// Máscara do CPF para as telas (spec 001, D10 e FR-006): mostra só os 6 dígitos do meio (`***.456.789-**`).
// O CPF inteiro fica no banco; nunca na sessão.

export const CPF_MASCARADO_VAZIO = '***.***.***-**';

export const mascararCpf = (cpf) => {
    if (typeof cpf !== 'string') return CPF_MASCARADO_VAZIO;
    const digitos = cpf.replace(/\D/g, '');
    if (digitos.length !== 11) return CPF_MASCARADO_VAZIO;
    return `***.${digitos.slice(3, 6)}.${digitos.slice(6, 9)}-**`;
};
