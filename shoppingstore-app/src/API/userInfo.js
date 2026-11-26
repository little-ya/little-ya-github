import axiosInstance from "@/utils/axiosInstance";

const userInfo = {
  userCheckLogin({ account, password }) {
    return axiosInstance.post(`/userInfo/userCheckLogin`, {
      account,
      password,
    });
  },
  editUserAvater(formData) {
    return axiosInstance.post(`/userInfo/editUserAvater`, formData);
  },
};

export default userInfo;
