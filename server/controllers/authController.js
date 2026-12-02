import userModel from "../models/userModel.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import transpoter from "../config/nodemailer.js";
import crypto from "node:crypto";

//We first need to register our user in the database
export const register = async (req, res) => {
    const {name, email, password} = req.body;

    //check if all fields are filled
    if(!name || !email || !password){
        return res.json({
            success:false,
            message: "Missing Details"
        });
    }
    //Try to do something if an error occurs, then print an error message instead of crashing the server
    try {
        //Now create the user's account and store that message in the database
        const existingUser = await userModel.findOne({email});

        if (existingUser){
            return res.json({
                success:false,
                message: "User already exists"
            });
        }
        //If the user with that email does not exist, now save the user email and hash the password before saving it
        const hashedPassword = await bcrypt.hash(password, 10);  //This hashed password is what we will save in the database

        //Now create the user for the database
        const user = new userModel({name, email, password: hashedPassword});
        await user.save();  //This will save the user in the database.

        //Now we have to send 1 token for authentication and we will send this token using cookies
        //HTTP is stateless. The token is how the server recognizes a logged-in user without asking for the password each time.
        const token = jwt.sign({id:user._id}, process.env.JWT_SECRET, {expiresIn: '7d'});    //create the token and store it in a variable called token
        // jwt.sign is what combines all properties required for creating the token
        //{id:user._id} - we store the user's MONGODB_id, so that later we can know who is making a request.
        //process.env.JWT_SECRET  - a secret key from your .env file. It signs the token so nobody can fake one
        //expiresIn: '7d'  - the token stops working after 7 days.

        //Now that we have created the toke, lets send the token inside a cookie
        res.cookie('token', token, {
            httpOnly: true,  //JavaScript in the browser cannot read this cookie. This protects it from being stolen by malicious scripts
            secure: process.env.NODE_ENV === 'production',
            samesite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        //Sending a welcome email
        const mailOption = {
            from: process.env.SENDER_EMAIL,
            to: email,
            subject: 'Welcome to NGS',
            text: `Welcome to NGS. Your account has been created with email id: ${email}`
        }
        await transpoter.sendMail(mailOption);

        return res.json({success: true, message:"User created successfully"});

    } catch (error) {
        return res.json({
            success: false, 
            message: error.message
        });
    }
}

//This is the whole flow.
//1. React sends the name, email and password
//2. The function check nothing is missing
//3. It checks the email is not registered. (The user does not exist)
//4. It hashes the password
//5. It saves the new user with the hashed password in MongoDB
//6. It creates a JWT containing the user's _id
//7. It sends a JWT back inside a cookie
//8. It replies success

//Now that the user has been registered successfully in the database, create a login function to enable a registered user to enter 
//Create a Login Controller.
export const login = async (req, res) => {
    //Destructure the request body to create 2 variables from the user
    const {email, password} = req.body
    if(!email || !password){
        res.json({success: false, message: "All fields are important"});
    }
    //Create the try catch block to try a task and if it fails print an error
    try {
        //If user does not exist print an error message
        const user = await userModel.findOne({email});
        if(!user){
            res.json({success: false, message: "User does not exist"})
        }
        //If the user exists, then compare the user password with the hashed password in the database

        const matching = await bcrypt.compare(password, user.password);
        if(!matching){
            res.json({success: false, message: "Invalid Password"});
        }
        //If the passwords do match then create the token and put it inside a cookie which will send it to the browser to tell the browser that this is them same 
        //user who actually logged in and this will prevent the user from inputing the password in order to login again and this will improve the user experience 
        //with our web application
        
        const token = jwt.sign({id:user._id}, process.env.JWT_SECRET, {expiresIn : '7d'});

        res.cookie('token', token, {
            httpOnly: true,  //Javascript in the browser cannot read this cookie
            secure: process.env.NODE_ENV === 'production',  //Its secure only in production environment
            samesite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        return res.json({success: true,
            message: "Logged In Successfully"
        });


    } catch (error) {
        return res.json({success: false, message: error.message});
    }
}


//Now create the logout fucntion
export const logout = async (req, res) => {
    //Now we have to just clear the cookie from the response and the user will logout immediately.
    try {
        
        res.clearCookie('token', {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            samesite: process.env.NODE_ENV === 'production' ? 'none' : 'strict',
        });

        return res.json({success:true, message:"Logged Out"})

    } catch (error) {
        return res.json({success: false, message: error.message});        
    }
}

//Function to send the verification OTP
export const sendVerifyOtp = async (req, res) => {

    try {
        //Get the user Id to verify the user using their email.
        const userId = req.userId;
        //Find the user in the database
        const user = await userModel.findById(userId);
        //Now if the account is verified,
        if(user.isAccountVerified){
            return res.json({success: false, message: "Account Already Verified"});
        }
        //If account is not yet verified, add the script to generate an otp and send to user email
        const otp = String(Math.floor(100000 + Math.random() * 900000));
        //Now save this otp to the database for this user
        user.verifyOtp = otp;
        user.verifyOtpExpireAt = Date.now() + 24 * 60 * 60 * 1000;

        await user.save();
        //After updating and saving the user, we will then send the otp to the user's email

        const mailOption = {
            from: process.env.SENDER_EMAIL,
            to: user.email,
            subject: "Account verification OTP",
            text: `Your OTP is ${otp}. Verify your account using this OTP.`
        }
        await transpoter.sendMail(mailOption);

        res.json({success: true, message: "Verification email sent successfully"});

    } catch (error) {
        return res.json({success: false, message: error.message});            
    }
}

//The create a function to verify the email by entering the otp sent to his email
//Send the email verification otp
export const verifyEmail = async (req, res) => {
    const userId = req.userId;
    const {otp} = req.body || {};

    if(!userId || !otp){
        return res.json({success: false, message: "Missing Details"});
    }

    try {
        const user = await userModel.findById(userId);
        if(!user){
            return res.json({success: false, message: "User Not Found"});
        }
        //If user is available now check if otp is available or correct
        if(user.verifyOtp === '' || user.verifyOtp !== otp){
            return res.json({success: false, message: "Invalid OTP"});
        }
        //If OTP is correct now check if it has expired.
        if(user.verifyOtpExpireAt < Date.now()){
            return res.json({success: false, message: "OTP Expired"});
        }
        //If OTP is not expired then verify the user
        user.isAccountVerified = true;
        user.verifyOtp = '';
        user.verifyOtpExpireAt = 0;

        //Now save the updated user
        await user.save();
        return res.json({success: true, message: "Email verified successfully"});

        
    } catch (error) {
        return res.json({success: false, message: error.message});
    }
}

//Create a function to check if the user is authenticated
export const isAuthenticated = async(req, res) => {
    try {
        
        return res.json({success: true});

    } catch (error) {
        return res.json({success: false, message: error.message});
    }
}

//Create a controller function to send a password reset otp
export const sendResetOtp = async(req, res) => {
    const {email} = req.body;

    if(!email){
        return res.json({success: false, message: "Email is required"});
    } 
    
    try {   
        const user = await userModel.findOne({email});

        if(!user){
            return res.json({success: true, message: "User Not Found"});
        }
        //If the user exists create a new otp, save it in the database and send it to his/her email
        const otp = String(crypto.randomInt(100000, 1000000));
        //save the otp and expiry date in the database
        user.resetOtp = otp;
        user.resetOtpExpireAt = Date.now() + 15 * 60 * 1000;

        await user.save();
        
        //Now send the otp to the user's email
        const mailOption = {
            from: process.env.SENDER_EMAIL,
            to: email,
            subject: "Password Reset OTP",
            text: `Your password reset otp is ${otp}. Use it to reset your password.`
        }
        await transpoter.sendMail(mailOption);
        
        return res.json({success: true, message: "Otp sent to your Email"});

    } catch (error) {
        return res.json({success: false, message: error.message});
    }
}

//Create a controller function to Reset the password
export const resetPassword = async (req, res) => {
    const {email, otp, newPassword} = req.body;

    if(!email || !otp || !newPassword ){
        return res.json({success: false, message: "All fields are required"});
    }
    try {
        const user = await userModel.findOne({email});
        //If the user doesn't exist
        if(!user){
            return res.json({success: false, message: "User Not found"});
        }

        //If the user is available check the otp
        if(user.resetOtp === '' || user.resetOtp !== otp){
            return res.json({success: false, message: "Invalid OTP"});
        }
        //If otp is correct check the expiry date
        if(user.resetOtpExpireAt < Date.now()){
            return res.json({success: false, message: "OTP Expired"});
        }
        //If otp is correct and it has not expired then hash the new password and save it in the database
        const hashedPassword = await bcrypt.hash(newPassword, 10);
        //Now save the new password to the database

        user.password = hashedPassword;
        user.resetOtp = '';
        user.resetOtpExpireAt = 0;

        await user.save();

        return res.json({success: true, message: "Password has been reset Successfully"});

    } catch (error) {
        return res.json({success: false, message: error.message});
    }
}
