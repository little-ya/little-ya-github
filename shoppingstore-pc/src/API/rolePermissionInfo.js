import axiosInstance from "@/utils/axiosInstance";

const rolePermissionInfo = {
    // 通过用户id获取权限
    getPermissionListByRoleId(role_id) {
        return axiosInstance.get(`/rolePermissionInfo/getPermissionListByRoleId/${role_id}`, {
            params: {
                role_id
            }
        })
    },
    // 保存数据
    savePermission(role_id, permisssionIdList) {
        return axiosInstance.put(`/rolePermissionInfo/savePermission/${role_id}`, {
            permisssionIdList
        })
    }
}


export default rolePermissionInfo;