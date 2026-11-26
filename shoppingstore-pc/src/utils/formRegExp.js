/*
 * @Author: zhangya 1069615357@qq.com
 * @Date: 2024-04-22 17:31:49
 * @LastEditors: zhangya 1069615357@qq.com
 * @LastEditTime: 2025-01-06 11:06:47
 * @FilePath: \shoppingstore-pc\src\utils\formRegExp.js
 * @Description: 这是默认设置,请设置`customMade`, 打开koroFileHeader查看配置 进行设置: https://github.com/OBKoro1/koro1FileHeader/wiki/%E9%85%8D%E7%BD%AE
 */
/**
 * @param {RegExp} reg
 * @returns
 */
export const formRegExp = (reg) => {
  return function (rules, value, callback) {
    if (value === "") {
      callback(new Error("当前不能为空"));
    } else {
      if (reg.test(value)) {
        callback();
      } else {
        callback(new Error("输入的格式不正确"));
      }
    }
  };
};
export const regConstant = {
  phone:
    /^(0|86|17951)?(13[0-9]|15[012356789]|166|17[3678]|18[0-9]|14[57])[0-9]{8}$/,
  email: /\w+([-+.]\w+)*@\w+([-.]\w+)*\.\w+([-.]\w+)*/,
};
