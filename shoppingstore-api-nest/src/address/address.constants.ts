export const MAX_USER_ADDRESSES = 50;

// 允许数字、加号、连字符与普通空格，拒绝换行/制表等控制空白字符
export const RECEIVER_PHONE_PATTERN = /^(?=.*\d)[0-9+\- ]{6,30}$/;
