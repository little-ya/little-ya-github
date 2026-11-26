import axiosInstance from "@/utils/axiosInstance";

const userInfo = {
    getListByPage({ account, telephone, pageIndex }) {
        return axiosInstance.get("/userInfo/getListByPage", {
            params: {
                account, telephone, pageIndex
            }
        })
    },
    deleteById(id) {
        return axiosInstance.delete(`/userInfo/deleteById/${id}`);
    },
    uploadUserAvatar(base64) {
        return axiosInstance.post(`/userInfo/uploadUserAvatar`, {
            base64
        })
    },
    add({ account, password, nick_name, avatar, telephone, email }) {
        return axiosInstance.post(`/userInfo/add`, {
            account, password, nick_name, avatar, telephone, email
        })
    },
    update({ account, nick_name, avatar, telephone, email, id }) {
        return axiosInstance.put(`/userInfo/update/${id}`, {
            account, nick_name, avatar, telephone, email, id
        })
    },
    findById(id) {
        return axiosInstance.get(`/userInfo/findById/${id}`);
    },
    checkLogin({ account, password }) {
        return axiosInstance.get("/userInfo/checkLogin", {
            params: {
                account, password
            }
        })
    }
}

export default userInfo;