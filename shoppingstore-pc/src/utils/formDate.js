// 日期格式化

import { dayjs } from "element-plus";
const formDate = (date, split = "YYYY-MM-DD HH:mm:ss") => {
  let d = dayjs(date);
  if (d.isValid()) {
    return d.format(split);
  } else {
    return "";
  }
};

export default formDate;
