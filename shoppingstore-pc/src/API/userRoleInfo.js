import axiosInstance from "@/utils/axiosInstance";

const userRoleInfo = {
    getUserRoleByUserId(user_id) {
        return axiosInstance.get("/userRoleInfo/getUserRoleByUserId", {
            params: {
                user_id
            }
        })
    },

    saveRoleData(user_id, roleList) {
        return axiosInstance.put(`/userRoleInfo/saveRoleData/${user_id}`, {
            roleList
        })
    }
}
export default userRoleInfo;